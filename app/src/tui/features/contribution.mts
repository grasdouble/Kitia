import type { Key } from 'ink';
import { useRef, useState } from 'react';

import type {
  ContributionOptions,
  ContributionRequest,
  ContributionReview,
  ContributionSelector,
  ContributionSubmission,
} from '../../application/contribution.js';
import type { CatalogResource } from '../../core/resources/model.js';
import { DASHBOARD_THEME } from '../colors.js';
import type { DashboardActions } from '../contracts.js';
import { modalFrame } from '../modals.mjs';

const CONTROL_CHARACTERS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;
export function safeTerminalText(value: string): string {
  return value.replace(CONTROL_CHARACTERS, '\uFFFD');
}

const selectorFor = (resource: CatalogResource): ContributionSelector | null =>
  (resource.scope === 'project' || resource.scope === 'user') && resource.managed === false
    ? { scope: resource.scope, kind: resource.kind, id: resource.id }
    : null;

type FormState = {
  resource: CatalogResource;
  selector: ContributionSelector;
  options: ContributionOptions;
  catalogIndex: number;
  copyIndex: number;
  destinationIndex: number;
  destinations: string[];
  loading: boolean;
  sending: boolean;
  review: ContributionReview | null;
  excluded: Set<string>;
  filePool: ContributionReview['files'];
  selectedFile: number;
  fileTextOffset: number;
  field: 'files' | 'title' | 'body';
  title: string;
  body: string;
  message: string;
  submittedUrl?: string;
};

export function useContribution(actions: DashboardActions, columns: number) {
  const requestId = useRef(0);
  const [form, setForm] = useState<FormState | null>(null);
  const callbacks = actions;
  const update = (change: Partial<FormState>) => setForm((current) => (current ? { ...current, ...change } : current));
  const open = async (resource: CatalogResource) => {
    const id = ++requestId.current;
    const selector = selectorFor(resource);
    if (
      !selector ||
      !callbacks.contributionOptions ||
      !callbacks.contributionDestinations ||
      !callbacks.reviewContribution ||
      !callbacks.submitContribution
    )
      return;
    setForm({
      resource,
      selector,
      options: { copies: [], catalogs: [] },
      catalogIndex: 0,
      copyIndex: -1,
      destinationIndex: -1,
      destinations: [],
      loading: true,
      sending: false,
      review: null,
      excluded: new Set(),
      filePool: [],
      selectedFile: 0,
      fileTextOffset: 0,
      field: 'files',
      title: '',
      body: '',
      message: '',
    });
    try {
      const options = await callbacks.contributionOptions(selector);
      if (requestId.current !== id) return;
      update({ options, copyIndex: options.copies.length === 1 ? 0 : -1 });
      const catalog = options.catalogs[0];
      const destinations = catalog ? await callbacks.contributionDestinations(catalog.name, selector.kind) : [];
      setForm((current) =>
        requestId.current === id && current?.resource === resource
          ? {
              ...current,
              options,
              copyIndex: options.copies.length === 1 ? 0 : -1,
              destinations,
              destinationIndex: destinations.length === 1 ? 0 : -1,
              loading: false,
              message: options.catalogs.length ? '' : 'No contribution catalog is available.',
            }
          : current,
      );
    } catch (error) {
      setForm((current) =>
        requestId.current === id && current?.resource === resource
          ? { ...current, loading: false, message: error instanceof Error ? error.message : String(error) }
          : current,
      );
    }
  };
  const requestFor = (state: FormState): ContributionRequest => ({
    selector: state.selector,
    catalog: state.options.catalogs[state.catalogIndex]?.name || '',
    copy: state.options.copies[state.copyIndex] || '',
    destination: state.destinations[state.destinationIndex] || '',
    exclude: [...state.excluded],
  });
  const review = async (state: FormState) => {
    if (!callbacks.reviewContribution) return;
    const id = requestId.current;
    update({ loading: true, message: 'Reviewing local files…' });
    try {
      const result = await callbacks.reviewContribution(requestFor(state));
      setForm((current) =>
        requestId.current === id && current
          ? {
              ...current,
              loading: false,
              review: result,
              filePool: Array.from(
                new Map(
                  [...current.filePool.filter((file) => state.excluded.has(file.source)), ...result.files].map(
                    (file) => [file.source, file],
                  ),
                ).values(),
              ).sort((a, b) => a.source.localeCompare(b.source)),
              title: current.filePool.length ? current.title : result.title,
              body: current.filePool.length ? current.body : result.body,
              excluded: state.excluded,
              selectedFile: Math.min(current.selectedFile, result.files.length + state.excluded.size - 1),
              fileTextOffset: 0,
              field: 'files',
              message: '',
            }
          : current,
      );
    } catch (error) {
      if (requestId.current === id)
        update({ loading: false, message: error instanceof Error ? error.message : String(error) });
    }
  };
  const submit = async (state: FormState) => {
    if (!state.review || !callbacks.submitContribution) return;
    if (state.review.blocked.length || state.review.problem) {
      update({
        message: state.review.problem || 'Submission blocked: exclude blocked optional files and review again.',
      });
      return;
    }
    update({ loading: true, sending: true, message: 'Submitting contribution…' });
    const id = requestId.current;
    const submission: ContributionSubmission = {
      request: requestFor(state),
      stamp: state.review.stamp,
      title: state.title,
      body: state.body,
    };
    try {
      const url = await callbacks.submitContribution(submission);
      if (requestId.current === id)
        update({ loading: false, sending: false, submittedUrl: url, message: 'Contribution submitted successfully.' });
    } catch (error) {
      if (requestId.current === id) {
        const stale = Boolean(error && typeof error === 'object' && 'code' in error && error.code === 'STALE_SOURCE');
        update({
          loading: false,
          sending: false,
          ...(stale ? { review: null } : {}),
          message: stale
            ? 'The local source changed after review. Press Enter to review it again before retrying.'
            : error instanceof Error
              ? error.message
              : String(error),
        });
      }
    }
  };
  const handleInput = (input: string, key: Key) => {
    if (!form) return;
    if (form.loading) {
      if (!form.sending && (key.escape || (key.ctrl && input.toLowerCase() === 'c'))) {
        requestId.current++;
        setForm(null);
      }
      return;
    }
    if (form.submittedUrl) {
      if (key.return || key.escape) {
        requestId.current++;
        setForm(null);
      }
      return;
    }
    if (key.escape || (key.ctrl && input.toLowerCase() === 'c')) {
      requestId.current++;
      setForm(null);
      return;
    }
    if (!form.review) {
      const catalogCount = form.options.catalogs.length;
      const copyCount = form.options.copies.length;
      const destinationCount = form.destinations.length;
      if (key.tab || key.downArrow) {
        if (form.field === 'files') update({ field: 'title' });
        else if (form.field === 'title') update({ field: 'body' });
        else update({ field: 'files' });
      } else if (key.leftArrow || key.rightArrow) {
        const direction = key.rightArrow ? 1 : -1;
        if (form.field === 'files' && catalogCount) {
          const index = (form.catalogIndex + direction + catalogCount) % catalogCount;
          const nextCatalog = form.options.catalogs[index];
          update({
            catalogIndex: index,
            destinations: [],
            destinationIndex: -1,
            loading: true,
            excluded: new Set(),
            filePool: [],
            selectedFile: 0,
            message: '',
          });
          const id = requestId.current;
          void callbacks
            .contributionDestinations?.(nextCatalog.name, form.selector.kind)
            .then((destinations) =>
              setForm((current) =>
                requestId.current === id && current
                  ? { ...current, destinations, destinationIndex: destinations.length === 1 ? 0 : -1, loading: false }
                  : current,
              ),
            )
            .catch((error) => {
              if (requestId.current === id) update({ loading: false, message: String(error) });
            });
        } else if (form.field === 'title' && copyCount) {
          update({
            copyIndex:
              form.copyIndex < 0
                ? direction > 0
                  ? 0
                  : copyCount - 1
                : (form.copyIndex + direction + copyCount) % copyCount,
            excluded: new Set(),
            filePool: [],
            selectedFile: 0,
          });
        } else if (form.field === 'body' && destinationCount) {
          update({
            destinationIndex:
              form.destinationIndex < 0
                ? direction > 0
                  ? 0
                  : destinationCount - 1
                : (form.destinationIndex + direction + destinationCount) % destinationCount,
            excluded: new Set(),
            filePool: [],
            selectedFile: 0,
          });
        }
      } else if (input.toLowerCase() === 'r') void open(form.resource);
      else if (key.return && form.options.catalogs.length && form.copyIndex >= 0 && form.destinationIndex >= 0)
        void review(form);
      return;
    }
    if (form.field === 'files') {
      const files = form.filePool;
      if (input === '[' || input === ']') {
        const file = files[form.selectedFile];
        const lineCount = file?.text?.split('\n').length || 0;
        update({
          fileTextOffset: Math.max(
            0,
            Math.min(Math.max(0, lineCount - 8), form.fileTextOffset + (input === ']' ? 8 : -8)),
          ),
        });
      } else if ((key.upArrow || key.downArrow) && files.length)
        update({
          selectedFile: Math.max(0, Math.min(files.length - 1, form.selectedFile + (key.downArrow ? 1 : -1))),
          fileTextOffset: 0,
        });
      else if (input === ' ' && files[form.selectedFile]) {
        const file = files[form.selectedFile];
        if (file.source === form.options.copies[form.copyIndex]) {
          update({ message: 'The required entry file cannot be excluded.' });
          return;
        }
        const excluded = new Set(form.excluded);
        if (excluded.has(file.source)) excluded.delete(file.source);
        else excluded.add(file.source);
        void review({ ...form, excluded });
      } else if (input.toLowerCase() === 't') update({ field: 'title' });
      else if (input.toLowerCase() === 'b') update({ field: 'body' });
      else if (input.toLowerCase() === 'r') void review(form);
      else if (input.toLowerCase() === 'f') update({ field: 'files' });
      else if (input.toLowerCase() === 's') void submit(form);
    } else {
      const field = form.field;
      const value = form[field];
      if (key.tab) update({ field: field === 'title' ? 'body' : 'files' });
      else if (key.backspace || key.delete) update({ [field]: value.slice(0, -1) });
      else if (key.return && field === 'body') update({ body: `${value}\n`.slice(0, 65_536) });
      else if (!key.ctrl && !key.meta && input && !key.return) {
        update({
          [field]: (value + (field === 'title' ? input.replace(/[\r\n]/g, '') : input)).slice(
            0,
            field === 'title' ? 256 : 65_536,
          ),
        });
      }
    }
  };
  const modal = (currentColumns = columns) => {
    if (!form) return null;
    const { review: result } = form;
    const lines: string[] = [
      safeTerminalText(`${form.selector.scope.toUpperCase()} ${form.selector.kind} · ${form.selector.id}`),
    ];
    if (!result) {
      lines.push(
        safeTerminalText(
          `Catalog${form.field === 'files' ? ' ›' : ''}: ${form.options.catalogs[form.catalogIndex]?.name || '(none)'}`,
        ),
        safeTerminalText(
          `Copy${form.field === 'title' ? ' ›' : ''}: ${form.options.copies[form.copyIndex] || (form.options.copies.length ? '(choose one)' : '(none)')}`,
        ),
        safeTerminalText(
          `Destination${form.field === 'body' ? ' ›' : ''}: ${form.destinations[form.destinationIndex] || (form.destinations.length ? '(choose one)' : '(none)')}`,
        ),
        'Tab select field · ←/→ choose · Enter review · R retry options · Esc cancel',
      );
      if (!form.options.catalogs.length) lines.push('Blocked: no contribution catalogs are available.');
      if (!form.options.copies.length) lines.push('Blocked: no copy location is available for this resource.');
      else if (form.copyIndex < 0) lines.push('Blocked: select one local copy.');
      if (form.options.catalogs.length && !form.destinations.length)
        lines.push('Blocked: this catalog has no supported discovery directory for this resource kind.');
      else if (form.destinationIndex < 0) lines.push('Blocked: select one destination directory.');
    } else {
      lines.push(
        `Published: ${safeTerminalText(result.id)} · ${safeTerminalText(result.repository)}`,
        `Base: ${safeTerminalText(result.baseBranch)} @ ${safeTerminalText(result.baseCommit)}`,
        `Push: ${safeTerminalText(result.pushRepository)} · ${result.visibility}${result.createFork ? ' · fork will be created' : ''}`,
      );
      lines.push(
        `Title [${form.field === 'title' ? 'editing' : 'T'}]: ${safeTerminalText(form.title)}`,
        `Body [${form.field === 'body' ? 'editing' : 'B'}]: ${safeTerminalText(form.body.slice(0, 100))}`,
      );
      if (form.filePool.length) {
        const file = form.filePool[form.selectedFile];
        lines.push(`Files (${form.filePool.length}) · ↑↓ select · [ ] inspect text · Space exclude · R review`);
        const start = Math.max(0, Math.min(form.selectedFile - 1, form.filePool.length - 3));
        for (const [index, entry] of form.filePool.slice(start, start + 3).entries())
          lines.push(
            `${index + start === form.selectedFile ? '›' : ' '} ${form.excluded.has(entry.source) ? '[excluded]' : '[include]'} ${safeTerminalText(entry.source)} → ${safeTerminalText(entry.path)} · ${entry.size} bytes${entry.executable ? ' · executable' : ''}`,
          );
        if (file)
          lines.push(
            `SHA-256 ${file.sha256}`,
            `--- selected file · lines ${form.fileTextOffset + 1}-${form.fileTextOffset + 8} ---`,
            ...(file.text === null
              ? ['Binary or secret-scanned content; text is unavailable.']
              : safeTerminalText(file.text)
                  .split('\n')
                  .slice(form.fileTextOffset, form.fileTextOffset + 8)),
          );
      }
      if (result.blocked.length)
        lines.push(
          `BLOCKED: detected secrets: ${result.blocked.map(safeTerminalText).join(', ')}`,
          'Exclude optional blocked files and review again before submitting.',
        );
      if (result.problem) lines.push(`BLOCKED: ${safeTerminalText(result.problem)}`);
      if (result.excluded.length) lines.push(`Excluded: ${result.excluded.map(safeTerminalText).join(', ')}`);
      if (form.submittedUrl) lines.push(`Submitted: ${safeTerminalText(form.submittedUrl)}`, 'Press Enter to close.');
      lines.push(
        `Review ${safeTerminalText(result.stamp.slice(0, 12))} · ${result.blocked.length || result.problem ? 'submission blocked' : 'S submit only after reviewing'} · R re-review · Esc close`,
      );
    }
    if (form.message) lines.push(safeTerminalText(form.message));
    return modalFrame(
      form.loading ? 'CONTRIBUTION · WORKING' : result ? 'CONTRIBUTION REVIEW' : 'CONTRIBUTE UNMANAGED RESOURCE',
      lines,
      currentColumns,
      DASHBOARD_THEME.semantic.accents.primary,
      90,
    );
  };
  return { active: Boolean(form), open, handleInput, modal };
}
