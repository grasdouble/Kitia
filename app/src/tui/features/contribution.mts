import { Box, type Key } from 'ink';
import React, { useEffect, useMemo, useRef, useState } from 'react';

import type {
  ContributionOptions,
  ContributionRequest,
  ContributionReview,
  ContributionSelector,
  ContributionSubmission,
} from '../../application/contribution.js';
import type { CatalogResource } from '../../core/resources/model.js';
import { highlightSource } from '../../presentation/source-highlighting.mjs';
import { DASHBOARD_THEME } from '../colors.js';
import { FileTreePane } from '../components/file-tree-pane.mjs';
import { SourcePane, wrapSource } from '../components/source-pane.mjs';
import type { DashboardActions } from '../contracts.js';
import { fitText, wrapText } from '../helpers.mjs';
import type { DashboardMouseTarget } from '../input-transport.mjs';
import { choiceGroup, compactSleepingCat, modalFrame } from '../modals.mjs';
import { adjacentTreeFile, fileSearch, previewTreeRows, treeWindow, treeWindowStart } from '../preview-tree.js';
const h = React.createElement;

const CONTROL_CHARACTERS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;
export function safeTerminalText(value: string): string {
  return value.replace(CONTROL_CHARACTERS, '\uFFFD');
}

const selectorFor = (resource: CatalogResource): ContributionSelector | null =>
  resource.scope === 'project' || resource.scope === 'user'
    ? {
        scope: resource.scope,
        kind: resource.kind,
        id: resource.id,
        ...(resource.managed === false ? {} : { installed: true, catalog: resource.catalog }),
      }
    : null;

type SetupField = 'catalog' | 'copy' | 'repository-directory';
const SETUP_FIELDS = ['catalog', 'copy', 'repository-directory', 'cancel', 'review'] as const;

function setupOptions(form: FormState, field: SetupField) {
  if (field === 'catalog')
    return form.options.catalogs.map(({ name, repository }) => ({
      title: safeTerminalText(name),
      detail: safeTerminalText(repository),
    }));
  const paths = field === 'copy' ? form.options.copies : form.destinations;
  return paths.map((entry) => ({ title: safeTerminalText(entry) }));
}

const indexKey = { catalog: 'catalogIndex', copy: 'copyIndex', 'repository-directory': 'destinationIndex' } as const;
type ReviewPage = 'files' | 'details' | 'excluded';
type ContributionTarget = Extract<DashboardMouseTarget, { type: `contribution-${string}` }>;
type ContributionAction = Extract<ContributionTarget, { type: 'contribution-action' }>['action'];
type ModalContent = Parameters<typeof modalFrame>[1];
const { accents, selected } = DASHBOARD_THEME.semantic;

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
  reviewedExclusions: ReadonlySet<string>;
  filePool: ContributionReview['files'];
  selectedFile: number;
  treeCursor?: number;
  treeOffset?: number;
  selectedExclusion: number;
  fileTextOffset: number;
  setupField: (typeof SETUP_FIELDS)[number];
  menu?: { field: SetupField; index: number };
  filePicker?: { query: string; index: number };
  page: ReviewPage;
  confirming?: boolean;
  filePane: 'tree' | 'preview';
  editor: 'title' | 'body' | null;
  title: string;
  body: string;
  message: string;
  submittedUrl?: string;
};

function proposedExclusions(state: FormState): string[] {
  const automatic = state.review?.excluded.filter((source) => !state.reviewedExclusions.has(source)) ?? [];
  return [...state.excluded, ...automatic.filter((source) => !state.excluded.has(source))];
}

function matchesReviewedProposal(state: FormState, previous: ContributionReview, next: ContributionReview): boolean {
  if (
    previous.id !== next.id ||
    previous.repository !== next.repository ||
    previous.baseBranch !== next.baseBranch ||
    previous.baseCommit !== next.baseCommit ||
    previous.pushRepository !== next.pushRepository ||
    previous.visibility !== next.visibility ||
    previous.createFork !== next.createFork
  )
    return false;
  const excluded = new Set(proposedExclusions(state));
  if (excluded.size !== next.excluded.length || next.excluded.some((source) => !excluded.has(source))) return false;
  const included = new Map(
    state.filePool.filter(({ source }) => !state.excluded.has(source)).map((file) => [file.source, file]),
  );
  return (
    included.size === next.files.length &&
    next.files.every(({ source, path, sha256, executable, change }) => {
      const file = included.get(source);
      return file?.path === path && file.sha256 === sha256 && file.executable === executable && file.change === change;
    })
  );
}

export function useContribution(actions: DashboardActions, columns: number, rows: number) {
  const requestId = useRef(0);
  const [form, setForm] = useState<FormState | null>(null);
  const [loadingFrame, setLoadingFrame] = useState(0);
  const callbacks = actions;
  useEffect(() => {
    if (!form?.loading) return;
    const timer = setInterval(() => setLoadingFrame((frame) => frame + 1), 450);
    return () => clearInterval(timer);
  }, [form?.loading]);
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
      reviewedExclusions: new Set(),
      filePool: [],
      selectedFile: 0,
      selectedExclusion: 0,
      fileTextOffset: 0,
      setupField: 'catalog',
      page: 'files',
      filePane: 'tree',
      editor: null,
      title: '',
      body: '',
      message: '',
    });
    try {
      const options = await callbacks.contributionOptions(selector);
      if (requestId.current !== id) return;
      const copyIndex = options.copies.length === 1 && !options.copyWarning ? 0 : -1;
      const catalog = options.catalogs[0];
      const destinations = options.sourcePath
        ? [options.sourcePath]
        : catalog
          ? await callbacks.contributionDestinations(catalog.name, selector.kind)
          : [];
      setForm((current) =>
        requestId.current === id && current?.resource === resource
          ? {
              ...current,
              options,
              copyIndex,
              destinations,
              destinationIndex: destinations.length === 1 ? 0 : -1,
              loading: false,
              message:
                options.copyWarning ??
                (selector.installed && !options.copies.length
                  ? 'No eligible local changes in any installed copy.'
                  : options.catalogs.length
                    ? ''
                    : 'No contribution catalog is available.'),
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
  const review = async (state: FormState, confirm = false) => {
    if (!callbacks.reviewContribution) return;
    const id = requestId.current;
    update({ loading: true, message: confirm ? 'Validating the proposal…' : 'Reviewing local files…' });
    try {
      const result = await callbacks.reviewContribution(requestFor(state));
      setForm((current) => {
        if (requestId.current !== id || !current) return current;
        const filePool = Array.from(
          new Map(
            [...current.filePool.filter(({ source }) => state.excluded.has(source)), ...result.files].map((file) => [
              file.source,
              file,
            ]),
          ).values(),
        ).sort((a, b) => a.source.localeCompare(b.source));
        const selectedSource = state.filePool[state.selectedFile]?.source;
        const nextIndex = filePool.findIndex(({ source }) => source === selectedSource);
        const changed = confirm && state.review && !matchesReviewedProposal(state, state.review, result);
        const ready = !result.blocked.length && !result.problem;
        return {
          ...current,
          loading: false,
          review: result,
          filePool,
          title: current.filePool.length ? current.title : result.title,
          body: current.filePool.length ? current.body : result.body,
          excluded: state.excluded,
          reviewedExclusions: state.excluded,
          selectedFile: nextIndex < 0 ? Math.max(0, Math.min(state.selectedFile, filePool.length - 1)) : nextIndex,
          treeCursor: undefined,
          treeOffset: undefined,
          filePane: state.filePane,
          selectedExclusion: Math.max(0, Math.min(state.selectedExclusion, result.excluded.length - 1)),
          fileTextOffset: confirm && nextIndex >= 0 ? state.fileTextOffset : 0,
          page: confirm ? state.page : state.page === 'excluded' ? 'excluded' : 'files',
          editor: null,
          confirming: confirm && ready && !changed,
          message:
            ready && changed ? 'Files or destination changed. Review the updated proposal before continuing.' : '',
        };
      });
    } catch (error) {
      if (requestId.current === id)
        update({ loading: false, message: error instanceof Error ? error.message : String(error) });
    }
  };
  const submit = async (state: FormState) => {
    if (!state.review || !callbacks.submitContribution) return;
    if (state.excluded !== state.reviewedExclusions) return;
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
          ...(stale ? { review: null, confirming: false, setupField: 'review' } : {}),
          message: stale
            ? 'The local source changed after review. Press Enter to review it again before retrying.'
            : error instanceof Error
              ? error.message
              : String(error),
        });
      }
    }
  };
  const width = Math.max(16, columns - 8);
  const split = columns >= 96;
  const treeWidth = Math.floor(width * 0.38);
  const visibleMessage = form?.loading ? '' : form?.message;
  const diagnostics =
    Number(Boolean(form?.review?.blocked.length)) +
    2 * Number(Boolean(form?.review?.problem)) +
    2 * Number(Boolean(visibleMessage));
  const spacious = rows >= 31;
  const fileRows = Math.max(1, rows - (spacious ? 26 : 20) - Math.max(0, diagnostics - 1));
  const details = form?.page === 'details';
  const previewRows = details
    ? Math.max(1, Math.min(7, rows - (spacious ? 28 : 20)))
    : form?.page === 'files'
      ? fileRows
      : Math.max(1, rows - 17);
  const file = form?.filePool[form.selectedFile];
  const picker = form?.filePicker;
  const choices = useMemo(() => {
    if (!form?.review) return [];
    const matches = fileSearch(picker?.query ?? '');
    const prefix = `${form.destinations[form.destinationIndex]}/`;
    return form.filePool.flatMap(({ source, path, change }, index) => {
      const relative = path.startsWith(prefix) ? path.slice(prefix.length) : path;
      const displayPath =
        !form.options.sourcePath && form.selector.kind === 'skill' && relative.includes('/')
          ? relative.slice(relative.indexOf('/') + 1)
          : relative;
      if (!matches(`${path}\n${source}`)) return [];
      const split = displayPath.lastIndexOf('/');
      const flag = form.excluded.has(source)
        ? '○'
        : form.review?.blocked.includes(source)
          ? '!'
          : change === 'delete'
            ? '−'
            : change === 'add'
              ? '+'
              : change === 'modify'
                ? '~'
                : '✓';
      return [
        {
          index,
          path: displayPath,
          title: `${flag} ${change ? `${change.toUpperCase()} ` : ''}${safeTerminalText(displayPath.slice(split + 1))}`,
          detail: split >= 0 ? safeTerminalText(displayPath.slice(0, split)) : undefined,
        },
      ];
    });
  }, [
    picker?.query,
    form?.filePool,
    form?.excluded,
    form?.review,
    form?.destinations,
    form?.destinationIndex,
    form?.selector.kind,
    form?.options.sourcePath,
  ]);
  const fileChoices = picker ? choices : [];
  const tree = useMemo(() => {
    const byPath = new Map(choices.map((choice) => [choice.path, choice]));
    return previewTreeRows(
      choices.map(({ path }) => ({ path, type: 'file' })),
      true,
    ).map(({ path, label, directory }) => ({
      label: safeTerminalText(label),
      directory,
      index: byPath.get(path)?.index,
      status: byPath.get(path)?.title[0],
    }));
  }, [choices]);
  const paneBorder = spacious;
  const paneRows = previewRows;
  const sourceWidth = split ? width - treeWidth - 1 : width;
  const editingBody = details && form.editor === 'body';
  const previewText = details ? form.body : (file?.patch ?? file?.text);
  const previewWidth = details ? width - (spacious ? 4 : 2) : Math.max(1, sourceWidth - 4);
  const sourceContent = useMemo(() => {
    if (previewText == null) return { lines: [] };
    const lines = safeTerminalText(previewText.replace(/\r\n/g, '\n'))
      .replaceAll('\t', '    ')
      .concat(editingBody ? '▏' : '')
      .split('\n');
    return { lines, syntax: !details && file && !file.patch ? highlightSource(file.path, lines) : undefined };
  }, [previewText, editingBody, details, file?.path, file?.patch]);
  const numbered = form?.page === 'files' && file?.text != null;
  const wrapped = useMemo(
    () => wrapSource(sourceContent, previewWidth, numbered),
    [sourceContent, previewWidth, numbered],
  );
  const preview = wrapped.lines;
  const canReview = Boolean(form?.options.catalogs.length && form.copyIndex >= 0 && form.destinationIndex >= 0);
  const dirty = Boolean(form && form.excluded !== form.reviewedExclusions);
  const blockedCount = form?.review?.blocked.filter((source) => !form.excluded.has(source)).length ?? 0;
  const reviewProblem = dirty ? undefined : form?.review?.problem;
  const canContinue = Boolean(form?.review && !blockedCount && !reviewProblem);
  const excludedPaths = form ? proposedExclusions(form) : [];
  const selectedExclusion = form?.selectedExclusion ?? 0;
  const excludedSource = excludedPaths[selectedExclusion];
  const canInclude = Boolean(excludedSource && form?.excluded.has(excludedSource));
  const exclusionStart = Math.max(0, selectedExclusion - previewRows + 1);
  const show = (page: ReviewPage) => {
    const manual = page === 'excluded' ? excludedPaths.findIndex((source) => form?.excluded.has(source)) : -1;
    update({
      page,
      editor: null,
      filePicker: undefined,
      confirming: false,
      fileTextOffset: 0,
      selectedExclusion: Math.max(0, manual),
      message: '',
    });
  };
  const close = () => {
    requestId.current++;
    setForm(null);
  };

  const toggleSetupMenu = (field: SetupField) => {
    if (!form || !setupOptions(form, field).length) return;
    update({
      setupField: field,
      menu: form.menu?.field === field ? undefined : { field, index: Math.max(0, form[indexKey[field]]) },
    });
  };

  const moveSetupMenu = (direction: -1 | 1) => {
    setForm((current) => {
      if (!current?.menu) return current;
      const { field, index } = current.menu;
      const count = setupOptions(current, field).length;
      return { ...current, menu: { field, index: Math.max(0, Math.min(count - 1, index + direction)) } };
    });
  };

  const chooseSetupOption = (field: SetupField, index: number) => {
    if (!form || form.menu?.field !== field || !setupOptions(form, field)[index]) return;
    update({ menu: undefined });
    const key = indexKey[field];
    if (form[key] === index) return;
    update({
      [key]: index,
      excluded: new Set(),
      reviewedExclusions: new Set(),
      filePool: [],
      selectedFile: 0,
      treeCursor: undefined,
      treeOffset: undefined,
      fileTextOffset: 0,
      message: '',
    });
    if (field !== 'catalog') return;
    update({ destinations: [], destinationIndex: -1, loading: true, message: 'Loading catalog directories…' });
    const id = requestId.current;
    void callbacks
      .contributionDestinations?.(form.options.catalogs[index].name, form.selector.kind)
      .then((destinations) => {
        if (requestId.current === id)
          update({ destinations, destinationIndex: destinations.length === 1 ? 0 : -1, loading: false, message: '' });
      })
      .catch((error: unknown) => {
        if (requestId.current === id)
          update({ loading: false, message: error instanceof Error ? error.message : String(error) });
      });
  };

  const toggleFilePicker = () => {
    if (form?.page !== 'files' || !file) return;
    update({ filePicker: picker ? undefined : { query: '', index: form.selectedFile } });
  };

  const moveFilePicker = (direction: number) => {
    setForm((current) => {
      if (!current?.filePicker || !fileChoices.length) return current;
      const { query, index } = current.filePicker;
      return {
        ...current,
        filePicker: { query, index: Math.max(0, Math.min(fileChoices.length - 1, index + direction)) },
      };
    });
  };

  const openFile = (index: number) => {
    if (!form?.filePool[index]) return;
    update({
      selectedFile: index,
      treeCursor: undefined,
      treeOffset: undefined,
      filePicker: undefined,
      fileTextOffset: index === form.selectedFile ? form.fileTextOffset : 0,
      filePane: 'preview',
    });
  };

  const chooseFile = (index: number) => {
    if (picker && fileChoices[index]) openFile(fileChoices[index].index);
  };

  const scrollTree = (direction: -1 | 1) => {
    setForm((current) => {
      if (!current) return current;
      const cursor = current.treeCursor ?? current.selectedFile;
      const start = treeWindowStart(tree, cursor, paneRows, current.treeOffset);
      const treeOffset = treeWindowStart(tree, cursor, paneRows, start + direction * 3);
      return treeOffset === start ? current : { ...current, treeOffset };
    });
  };

  const paginate = (direction: -1 | 1) => {
    if (!form?.review) return;
    if (form.page === 'excluded') {
      update({
        selectedExclusion: Math.max(0, Math.min(excludedPaths.length - 1, selectedExclusion + direction * previewRows)),
      });
      return;
    }
    const length = preview.length;
    update({
      fileTextOffset: Math.max(
        0,
        Math.min(Math.max(0, length - previewRows), form.fileTextOffset + direction * previewRows),
      ),
    });
  };

  const activate = (action: ContributionAction) => {
    if (!form || form.sending) return;
    if (action === 'close') return close();
    if (form.loading || form.submittedUrl) return;
    if (action === 'review') {
      if (canReview) void review(form);
      return;
    }
    if (!form.review) return;
    if (form.confirming) {
      if (action === 'create') void submit(form);
      else if (action === 'back') update({ confirming: false, message: '' });
      return;
    }
    if (action === 'confirm' && canContinue) void review(form, true);
    else if (action === 'back') update({ review: null, editor: null, message: '' });
    else if (action === 'switch-pane') update({ filePane: form.filePane === 'tree' ? 'preview' : 'tree' });
    else if (action === 'files' || action === 'details' || action === 'excluded') show(action);
    else if (action === 'previous' || action === 'next') paginate(action === 'next' ? 1 : -1);
    else if (action === 'include' && form.page === 'excluded' && canInclude) {
      const excluded = new Set(form.excluded);
      excluded.delete(excludedSource);
      const index = form.filePool.findIndex(({ source }) => source === excludedSource);
      update({
        excluded,
        message: '',
        selectedExclusion: Math.min(selectedExclusion, Math.max(0, excludedPaths.length - 2)),
        ...(index < 0
          ? {}
          : {
              filePane: 'preview',
              selectedFile: index,
              treeCursor: undefined,
              treeOffset: undefined,
              fileTextOffset: 0,
            }),
      });
    } else if (action === 'toggle' && file && form.page === 'files') {
      if (!form.options.sourcePath && file.source === form.options.copies[form.copyIndex]) return;
      const excluded = new Set(form.excluded);
      if (excluded.has(file.source)) excluded.delete(file.source);
      else excluded.add(file.source);
      update({ excluded, message: '' });
    }
  };

  const handleMouse = (target: DashboardMouseTarget) => {
    if (!form) return;
    if (target.type === 'contribution-action') activate(target.action);
    else if (form.loading || form.submittedUrl) return;
    else if (target.type === 'modal-select') {
      if (target.action === 'dismiss') update({ menu: undefined, filePicker: undefined });
      else if (target.action === 'toggle') {
        const { group } = target;
        if (group === 'contribution-file' && form.review) toggleFilePicker();
        else if (!form.review && (group === 'catalog' || group === 'copy' || group === 'repository-directory'))
          toggleSetupMenu(group);
      }
    } else if (target.type === 'modal-option') {
      const { group, index } = target;
      if (group === 'contribution-file' && form.review) chooseFile(index);
      else if (!form.review && (group === 'catalog' || group === 'copy' || group === 'repository-directory'))
        chooseSetupOption(group, index);
    } else if (target.type === 'contribution-field' && form.page === 'details') {
      update({ editor: target.field });
    } else if (
      target.type === 'contribution-tree-file' &&
      form.page === 'files' &&
      !form.confirming &&
      form.filePool[target.index]
    ) {
      openFile(target.index);
    } else if (
      target.type === 'contribution-excluded-file' &&
      form.page === 'excluded' &&
      excludedPaths[target.index]
    ) {
      update({ selectedExclusion: target.index });
    }
  };

  const handleInput = (input: string, key: Key) => {
    if (!form || form.sending) return;
    const character = input.toLowerCase();
    if (key.ctrl && character === 'c') return close();
    if (key.escape) {
      if (picker) update({ filePicker: undefined });
      else if (form.menu) update({ menu: undefined });
      else if (form.editor) update({ editor: null });
      else if (form.review && !form.loading && !form.submittedUrl) activate('back');
      else close();
      return;
    }
    if (form.loading) return;
    if (form.submittedUrl) {
      if (key.return) close();
      return;
    }
    if (picker) {
      if (key.return) chooseFile(picker.index);
      else if (key.upArrow || key.downArrow) moveFilePicker(key.downArrow ? 1 : -1);
      else if (key.pageUp || key.pageDown) moveFilePicker(key.pageDown ? 8 : -8);
      else if (key.backspace || key.delete)
        update({ filePicker: { query: Array.from(picker.query).slice(0, -1).join(''), index: 0 } });
      else if (key.ctrl && character === 'u') update({ filePicker: { query: '', index: 0 } });
      else if (!key.ctrl && !key.meta && input && !key.tab)
        update({
          filePicker: {
            query: (picker.query + input.replace(/[\u0000-\u001f\u007f-\u009f]/g, '')).slice(0, 256),
            index: 0,
          },
        });
      return;
    }
    if (!form.review) {
      if (form.menu) {
        if (key.upArrow || key.downArrow) return moveSetupMenu(key.downArrow ? 1 : -1);
        if (key.return || input === ' ') return chooseSetupOption(form.menu.field, form.menu.index);
        if (!key.tab) return;
      }
      if (key.tab) {
        const fields = canReview ? SETUP_FIELDS : SETUP_FIELDS.slice(0, -1);
        const index = fields.indexOf(form.setupField);
        update({
          menu: undefined,
          setupField: fields[(Math.max(0, index) + (key.shift ? fields.length - 1 : 1)) % fields.length],
        });
      } else if (character === 'r') void open(form.resource);
      else if (
        key.return ||
        input === ' ' ||
        (key.downArrow && form.setupField !== 'cancel' && form.setupField !== 'review')
      ) {
        if (form.setupField === 'cancel') activate('close');
        else if (form.setupField === 'review') activate('review');
        else toggleSetupMenu(form.setupField);
      }
      return;
    }
    if (form.editor) {
      const field = form.editor;
      const value = form[field];
      if (key.tab) update({ editor: field === 'title' ? 'body' : null });
      else if (key.backspace || key.delete) update({ [field]: Array.from(value).slice(0, -1).join('') });
      else if (key.ctrl && character === 'u') update({ [field]: '' });
      else if (key.return && field === 'title') update({ editor: null });
      else if ((!key.ctrl && !key.meta && input) || (key.return && field === 'body')) {
        const text = key.return ? '\n' : input;
        update({
          [field]: (value + (field === 'title' ? text.replace(/[\r\n]/g, '') : text)).slice(
            0,
            field === 'title' ? 256 : 65_536,
          ),
        });
      }
      return;
    }
    if (form.confirming) {
      if (key.return) activate('create');
      return;
    }
    if (key.tab) show(form.page === 'files' ? 'details' : form.page === 'details' ? 'excluded' : 'files');
    else if (character === 'f') show('files');
    else if (character === 'x') show('excluded');
    else if (character === 't' || character === 'b') {
      show('details');
      update({ editor: character === 't' ? 'title' : 'body' });
    } else if (character === 'r') activate('review');
    else if (character === 's') activate('confirm');
    else if (form.page === 'files' && input === '/') toggleFilePicker();
    else if (form.page === 'files' && key.return) openFile(form.treeCursor ?? form.selectedFile);
    else if (form.page === 'files' && character === 'v' && !split) activate('switch-pane');
    else if (key.pageUp || key.pageDown || input === '[' || input === ']')
      paginate(key.pageUp || input === '[' ? -1 : 1);
    else if (form.page === 'excluded' && (key.return || input === ' ')) activate('include');
    else if (form.page === 'excluded' && (key.upArrow || key.downArrow)) {
      update({
        selectedExclusion: Math.max(
          0,
          Math.min(excludedPaths.length - 1, selectedExclusion + (key.downArrow ? 1 : -1)),
        ),
      });
    } else if (form.page === 'files' && (key.upArrow || key.downArrow) && form.filePool.length) {
      const next = adjacentTreeFile(tree, form.treeCursor ?? form.selectedFile, key.downArrow ? 1 : -1);
      if (next !== undefined) update({ treeCursor: next, treeOffset: undefined, filePane: 'tree' });
    } else if (form.page === 'files' && input === ' ') activate('toggle');
  };

  const screen = () => {
    if (!form) return null;
    const result = form.review;
    const lines: ModalContent = [];
    const line = (text: string, color: string = accents.label, bold = false) =>
      lines.push({ text: fitText(safeTerminalText(text), width), color, bold });
    const gap = () => {
      if (spacious) line('');
    };
    const section = (label: string) => {
      gap();
      line(label, accents.label, true);
    };
    const textArea = (
      content: string[],
      minRows = 0,
      color: string = accents.label,
      mouseTarget?: DashboardMouseTarget,
    ) => {
      if (spacious) lines.push({ text: `╭${'─'.repeat(width - 2)}╮`, color });
      for (let index = 0; index < Math.max(content.length, minRows); index++) {
        const text = content[index] ?? '';
        lines.push({
          text: spacious ? `│ ${text.padEnd(previewWidth)} │` : `  ${text}`,
          preserveSpacing: true,
          color,
          mouseTarget,
        });
      }
      if (spacious) lines.push({ text: `╰${'─'.repeat(width - 2)}╯`, color });
    };
    const field = (
      label: string,
      value: string,
      mouseTarget: DashboardMouseTarget | undefined,
      focused: boolean,
      compact = true,
    ) => {
      line(label, focused ? selected : accents.label, true);
      lines.push({
        text: fitText(safeTerminalText(value) || '—', width - 4),
        selectInput: { compact },
        focused,
        mouseTarget,
      });
    };
    const dropdown = (label: string, value: string, group: SetupField, enabled: boolean) => {
      const indicator = form.menu?.field === group ? '▴' : '▾';
      field(
        label,
        enabled ? `${fitText(value, width - 6)} ${indicator}` : value,
        enabled ? { type: 'modal-select', action: 'toggle', group } : undefined,
        form.setupField === group,
        !spacious,
      );
    };
    const buttons = (choices: [ContributionAction, string, boolean?][], focused?: ContributionAction) => {
      const options = choices.map(([action, label, disabled]) => ({
        label,
        color: disabled ? accents.muted : selected,
        ...(!disabled ? { mouseTarget: { type: 'contribution-action' as const, action } } : {}),
      }));
      const group = choiceGroup(
        '',
        options,
        choices.findIndex(([action]) => action === focused),
      );
      if (group.text.length <= width) lines.push(group);
      else
        for (const option of options)
          lines.push({
            text: fitText(`[ ${option.label} ]`, width),
            color: option.color ?? (option.mouseTarget?.action === focused ? selected : accents.label),
            mouseTarget: option.mouseTarget,
          });
    };
    const page = () => {
      const offset = form.page === 'excluded' ? exclusionStart : form.fileTextOffset;
      const length = form.page === 'excluded' ? excludedPaths.length : preview.length;
      const choices: [ContributionAction, string][] = [];
      if (offset > 0) choices.push(['previous', 'Previous']);
      if (offset + previewRows < length) choices.push(['next', 'Next']);
      return choices;
    };
    const target = () => {
      if (!result) return;
      line(`Published: ${result.id} · ${result.repository}`, accents.label, true);
      if (result.sourcePath) line(`Source path: ${safeTerminalText(result.sourcePath)}`, accents.label);
      line(`Base: ${result.baseBranch} @ ${result.baseCommit}`, accents.muted);
      line(
        `Push: ${result.pushRepository} · ${result.visibility}${result.createFork ? ' · creates fork' : ''}`,
        accents.label,
      );
    };
    let heading = form.selector.installed ? 'PROPOSE LOCAL CHANGES' : 'CONTRIBUTE TO A CATALOG';
    line(`${form.selector.scope.toUpperCase()} · ${form.selector.kind} · ${form.selector.id}`, accents.muted);
    if (form.submittedUrl) {
      heading = 'PULL REQUEST CREATED';
      gap();
      lines.push(...wrapText(form.submittedUrl, width));
      gap();
      buttons([['close', 'Close']], 'close');
    } else if (!result) {
      line('1 / 3   Choose what to publish', accents.primary, true);
      gap();
      dropdown(
        'Catalog',
        form.options.catalogs[form.catalogIndex]?.name ?? 'No catalog configured',
        'catalog',
        Boolean(form.options.catalogs.length),
      );
      gap();
      dropdown(
        form.options.sourcePath ? 'Changed local copy' : 'Local copy',
        form.options.copies[form.copyIndex] ??
          (form.options.copies.length
            ? form.options.sourcePath
              ? 'Select one changed copy'
              : 'Select one local copy'
            : 'No local copy available'),
        'copy',
        Boolean(form.options.copies.length),
      );
      gap();
      dropdown(
        form.options.sourcePath ? 'Recorded source path' : 'Repository directory',
        form.destinations[form.destinationIndex] ??
          (form.destinations.length ? 'Select a directory' : 'No supported directory'),
        'repository-directory',
        Boolean(form.destinations.length),
      );
      gap();
      if (visibleMessage)
        lines.push(
          ...wrapText(safeTerminalText(visibleMessage), width, 2).map((text) => ({ text, color: accents.warning })),
        );
      buttons(
        canReview
          ? [
              ['close', 'Cancel'],
              ['review', 'Review files'],
            ]
          : [['close', 'Cancel']],
        form.setupField === 'review' ? 'review' : form.setupField === 'cancel' ? 'close' : undefined,
      );
      line(
        form.menu
          ? '↑/↓: move · Enter: select · Esc: dismiss'
          : 'Tab: field · Enter: open or activate · R: reload · Esc: close',
        accents.muted,
      );
    } else {
      heading = 'REVIEW CONTRIBUTION';
      line('2 / 3   Review your proposal', accents.primary, true);
      gap();
      buttons(
        [
          ['files', 'Files'],
          ['details', 'PR details'],
          ['excluded', 'Excluded'],
        ],
        form.page,
      );
      gap();
      if (form.page === 'details') {
        target();
        gap();
        field(
          'Pull request title',
          (form.editor === 'title' ? form.title.slice(-(width - 6)) : form.title) +
            (form.editor === 'title' ? '▏' : ''),
          { type: 'contribution-field', field: 'title' },
          form.editor === 'title',
          !spacious,
        );
        gap();
        const bodyTarget = { type: 'contribution-field', field: 'body' } as const;
        const bodyColor = editingBody ? selected : accents.label;
        line('Description', bodyColor, true);
        const start = editingBody
          ? Math.max(0, preview.length - previewRows)
          : Math.min(form.fileTextOffset, Math.max(0, preview.length - previewRows));
        textArea(preview.slice(start, start + previewRows), previewRows, bodyColor, bodyTarget);
      } else if (form.page === 'excluded') {
        const count = excludedPaths.length;
        line(`${count} excluded ${count === 1 ? 'file' : 'files'}`, accents.label, true);
        if (!count) line('All eligible files are included.', accents.muted);
        else {
          gap();
          for (const [offset, source] of excludedPaths.slice(exclusionStart, exclusionStart + previewRows).entries()) {
            const index = exclusionStart + offset;
            const focused = index === selectedExclusion;
            const kind = form.excluded.has(source) ? 'Manual' : 'Automatic';
            lines.push({
              text: fitText(`${focused ? '›' : ' '} [${kind}] ${safeTerminalText(source)}`, width),
              color: focused ? selected : accents.label,
              bold: focused,
              mouseTarget: { type: 'contribution-excluded-file', index },
            });
          }
          if (!canInclude) line('Automatic exclusions cannot be restored here.', accents.muted);
        }
      } else if (file) {
        line(
          `${form.selectedFile + 1} / ${form.filePool.length} files · ${result.visibility} repository`,
          accents.label,
          true,
        );
        const status = form.excluded.has(file.source) ? '○' : result.blocked.includes(file.source) ? '!' : '✓';
        const value = picker
          ? `${picker.query ? picker.query.slice(-(width - 8)) : 'Filter by name or path'}▏ ▴`
          : `${fitText(`${status} ${file.change ? `${file.change.toUpperCase()} ` : ''}${file.path}`, width - 6)} ▾`;
        field(
          picker ? `Find a file · ${fileChoices.length} ${fileChoices.length === 1 ? 'match' : 'matches'}` : 'File',
          value,
          { type: 'modal-select', action: 'toggle', group: 'contribution-file' },
          Boolean(picker),
          !spacious,
        );
        if (split || form.filePane === 'preview')
          line(`From ${file.source} · ${file.size} bytes${file.executable ? ' · executable' : ''}`, accents.muted);
        const treeVisible = split || form.filePane === 'tree';
        const sourceVisible = split || form.filePane === 'preview';
        const cursor = picker ? fileChoices[picker.index]?.index : (form.treeCursor ?? form.selectedFile);
        const visibleTree = treeWindow(tree, cursor, paneRows, picker ? undefined : form.treeOffset);
        const visibleSource =
          file.text === null
            ? [
                ...wrapText(`SHA-256 ${file.sha256}`, previewWidth),
                result.blocked.includes(file.source)
                  ? 'Content hidden: potential secret'
                  : form.excluded.has(file.source)
                    ? 'Excluded file; no content will be sent.'
                    : 'Binary file',
              ]
            : preview.slice(form.fileTextOffset, form.fileTextOffset + paneRows);
        const sidebarWidth = split ? treeWidth : width;
        const treePanel =
          treeVisible &&
          h(FileTreePane, {
            title: 'FILE TREE',
            width: sidebarWidth,
            bordered: paneBorder,
            bodyRows: paneRows,
            rows: visibleTree,
            selectedIndex: cursor,
            openIndex: form.selectedFile,
            statusColumn: true,
          });
        const sourcePanel =
          sourceVisible &&
          h(SourcePane, {
            title: `File preview${
              file.text !== null && preview.length > paneRows
                ? ` · ${form.fileTextOffset + 1}–${Math.min(preview.length, form.fileTextOffset + paneRows)} / ${preview.length}`
                : ''
            }`,
            width: sourceWidth,
            bodyRows: paneRows,
            bordered: paneBorder,
            color: selected,
            lines: visibleSource,
            gutter: wrapped.gutter && {
              digits: wrapped.gutter.digits,
              numbers: wrapped.gutter.numbers.slice(form.fileTextOffset, form.fileTextOffset + paneRows),
            },
            syntax:
              file.text === null
                ? undefined
                : wrapped.syntax?.slice(form.fileTextOffset, form.fileTextOffset + paneRows),
          });
        gap();
        lines.push({
          text: '',
          block: {
            height: paneRows + (paneBorder ? 4 : 2),
            content: h(Box, { paddingX: 2, gap: 1 }, treePanel, sourcePanel),
            scroll: treeVisible ? { width: sidebarWidth + 2, move: scrollTree } : undefined,
            targets: treeVisible
              ? visibleTree.flatMap(({ index }, row) =>
                  index === undefined
                    ? []
                    : [
                        {
                          row: row + (paneBorder ? 3 : 2),
                          width: sidebarWidth + 2,
                          target: { type: 'contribution-tree-file' as const, index },
                        },
                      ],
                )
              : undefined,
          },
        });
      }
      if (blockedCount) line(`Publication blocked: ${blockedCount} file(s) may contain secrets.`, accents.error, true);
      if (reviewProblem)
        lines.push(
          ...wrapText(safeTerminalText(reviewProblem), width, 2).map((text) => ({ text, color: accents.error })),
        );
      if (visibleMessage)
        lines.push(
          ...wrapText(safeTerminalText(visibleMessage), width, 2).map((text) => ({ text, color: accents.warning })),
        );
      const fileToggle: [ContributionAction, string][] =
        form.page === 'files' &&
        file &&
        (form.options.sourcePath || file.source !== form.options.copies[form.copyIndex])
          ? [['toggle', form.excluded.has(file.source) ? 'Include file' : 'Exclude file']]
          : [];
      const footer: [ContributionAction, string, boolean?][] = [
        ...(!form.editor ? page() : []),
        ...fileToggle,
        ['back', 'Back'],
      ];
      if (form.page === 'files' && !split)
        footer.unshift(['switch-pane', form.filePane === 'tree' ? 'Preview' : 'File tree']);
      if (form.page === 'excluded' && canInclude) footer.unshift(['include', 'Include file']);
      if (canContinue) footer.push(['confirm', 'Continue', Boolean(form.loading)]);
      if (!reviewProblem && !blockedCount && !visibleMessage) gap();
      buttons(footer);
      line(
        form.editor
          ? 'Tab / Esc: finish editing · Ctrl+U: clear field'
          : form.page === 'details'
            ? 'T / B: edit · [ ]: page description · Tab: switch view · S: continue'
            : form.page === 'excluded'
              ? '↑/↓: select · Enter: include · [ ]: page · Tab: switch view'
              : picker
                ? 'Type to filter · ↑/↓: move · Enter: select · Esc: dismiss'
                : '/: find · ↑/↓: move · Enter: open · Space: exclude · [ ]: page' + (split ? '' : ' · V: pane'),
        accents.muted,
      );
    }
    const frame = modalFrame(heading, lines, columns, form.submittedUrl ? accents.success : accents.primary, columns);
    if (picker)
      return {
        ...frame,
        selectMenu: {
          group: 'contribution-file' as const,
          items: fileChoices,
          index: picker.index,
          move: moveFilePicker,
          emptyLabel: 'No matching files',
        },
      };
    return form.menu
      ? {
          ...frame,
          selectMenu: {
            group: form.menu.field,
            index: form.menu.index,
            items: setupOptions(form, form.menu.field),
            move: moveSetupMenu,
          },
        }
      : frame;
  };
  const confirmation = () => {
    if (!form?.confirming || !form.review || form.submittedUrl) return null;
    const { review } = form;
    const deletions = review.files.filter(({ change }) => change === 'delete').length;
    return modalFrame(
      'CREATE PULL REQUEST',
      [
        { text: 'Confirm publication', bold: true, color: accents.primary },
        `Catalog: ${review.repository} · ${safeTerminalText(review.baseBranch)}`,
        `Push: ${review.pushRepository} · ${review.visibility}${review.createFork ? ' · creates fork' : ''}`,
        safeTerminalText(form.title),
        ...(review.sourcePath
          ? [
              `Source: ${safeTerminalText(review.sourcePath)}`,
              `${review.files.length} file change${review.files.length === 1 ? '' : 's'} · ${deletions} deletion${deletions === 1 ? '' : 's'}`,
            ]
          : [`${review.files.length} files will be sent to GitHub.`]),
        ...(form.message
          ? [
              {
                text: fitText(safeTerminalText(form.message), Math.max(16, Math.min(64, columns - 4) - 4)),
                color: accents.warning,
              },
            ]
          : []),
        ...(form.loading
          ? [
              {
                text: `LOADING · ${safeTerminalText(form.message || 'Submitting contribution…')}`,
                color: selected,
                bold: true,
              },
              { text: compactSleepingCat(loadingFrame), color: accents.primary },
            ]
          : []),
        choiceGroup(
          '',
          [
            {
              label: 'Back',
              color: form.loading ? accents.muted : undefined,
              ...(!form.loading
                ? { mouseTarget: { type: 'contribution-action' as const, action: 'back' as const } }
                : {}),
            },
            {
              label: 'Create PR',
              color: form.loading ? accents.muted : undefined,
              ...(!form.loading
                ? { mouseTarget: { type: 'contribution-action' as const, action: 'create' as const } }
                : {}),
            },
          ],
          1,
        ),
      ],
      columns,
      accents.primary,
    );
  };
  return {
    active: Boolean(form),
    loadingMessage: form?.loading ? form.message || 'Loading contribution options…' : undefined,
    open,
    handleInput,
    handleMouse,
    screen,
    confirmation,
  };
}
