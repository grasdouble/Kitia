'use strict';

import { Box, measureElement, Text, useInput, useStdin } from 'ink';
import type { DOMElement } from 'ink';
import React from 'react';

import { DASHBOARD_THEME } from './colors.js';
import { SelectInput } from './components/input/select-input.mjs';
import { Panel } from './components/panel.mjs';
import { categorizedShortcutLines, wrappedShortcutLines } from './components/shortcuts/shortcut-lines.mjs';
import { ShortcutsPanel } from './components/shortcuts/shortcuts-panel.mjs';
import { fitColumn, fitText, wrapText } from './helpers.mjs';
import {
  DashboardMouseRegions,
  type DashboardMouseRegion,
  type DashboardMouseTarget,
  type DashboardScrollRegion,
} from './input-transport.mjs';

type ModalOption = { label: string; color?: string; mouseTarget?: DashboardMouseTarget };
type ModalContentLine = {
  text: string;
  type?: 'choice-group' | 'selectable-option';
  label?: string;
  options?: ModalOption[];
  selectedIndex?: number;
  focused?: boolean;
  selected?: boolean;
  alignRight?: boolean;
  compactChoices?: boolean;
  color?: string;
  borderColor?: string;
  selectInput?: { compact: boolean };
  bold?: boolean;
  dimColor?: boolean;
  preserveSpacing?: boolean;
  mouseTarget?: DashboardMouseTarget;
  block?: {
    content: React.ReactNode;
    height: number;
    targets?: { row: number; width: number; target: DashboardMouseTarget }[];
    scroll?: { width: number; move: DashboardScrollRegion['move'] };
  };
};
type ModalContentEntry = string | ModalContentLine;
type ModalRenderedLine = ModalContentLine & { bodyText?: string; component?: 'choice-group' | 'selectable-option' };
type ChoiceGroupLine = ModalRenderedLine & {
  component: 'choice-group';
  label: string;
  options: ModalOption[];
  selectedIndex: number;
  focused: boolean;
};
type SelectableOptionLine = ModalRenderedLine & {
  component: 'selectable-option';
  label: string;
  bodyText: string;
  selected: boolean;
};
type ChoiceGroupEntry = ModalContentLine & {
  type: 'choice-group';
  label: string;
  options: ModalOption[];
  selectedIndex: number;
  focused: boolean;
};
type SelectableOptionEntry = ModalContentLine & { type: 'selectable-option'; label: string; selected: boolean };
type ModalFrameResult = {
  width: number;
  accent: string;
  panelTitle?: string;
  headerLines: Array<{ text: string }>;
  lines: ModalRenderedLine[];
  shortcuts: string[];
  scroll?: DashboardMouseRegion['scroll'];
  selectMenu?: {
    group: Extract<DashboardMouseTarget, { type: 'modal-option' }>['group'];
    items: { title: string; detail?: string; color?: string }[];
    emptyLabel?: string;
    index: number;
    move: NonNullable<DashboardMouseRegion['scroll']>;
  };
};
type ModalElementRef = React.RefObject<DOMElement | null>;
type ChoiceGroupRefs = { row: ModalElementRef; options: ModalElementRef[] };

const h = React.createElement;
const MODAL_BACKGROUND = DASHBOARD_THEME.semantic.modal.background;
const MODAL_FOREGROUND = DASHBOARD_THEME.semantic.modal.foreground;

const { semantic } = DASHBOARD_THEME;
function choiceLabel(choice: string): string {
  return choice.toUpperCase();
}

function choiceButtonWidth(choice: string): number {
  return choiceLabel(choice).length + 4;
}

function choiceOutline(choice: string): string {
  return `╭${'─'.repeat(choiceButtonWidth(choice) - 2)}╮`;
}

export function choiceGroup(
  label: string,
  choices: Array<string | ModalOption>,
  selectedIndex: number,
  focused = true,
  compactChoices = false,
): ChoiceGroupEntry {
  const options = choices.map((choice) => (typeof choice === 'string' ? { label: choice } : choice));
  const prefix = label ? `${label.padEnd(8)} ` : '';
  const text = `${prefix}${options.map(({ label }) => (compactChoices ? `[${label}]` : choiceOutline(label))).join(' ')}`;
  return {
    type: 'choice-group',
    text,
    label: prefix,
    options,
    selectedIndex,
    focused,
    compactChoices,
  };
}

export function categorizeShortcutHint(hint: string) {
  const groups: Record<'Actions' | 'Filters' | 'Display' | 'Navigation', string[]> = {
    Actions: [],
    Filters: [],
    Display: [],
    Navigation: [],
  };
  for (const shortcut of hint.split(' · ')) {
    const value = shortcut.toUpperCase();
    const category = /FILTER|SEARCH|TYPE TO|BACKSPACE|APPLY|CLEAR/.test(value)
      ? 'Filters'
      : /DETAILS|SHOW DETAILS|PANEL/.test(value)
        ? 'Display'
        : /↑|↓|←|→|PGUP|PGDN|TAB|NAVIGATE|SELECT|CHOOSE|MOVE|GUIDE|QUIT|BACK|NEXT|FINISH|INVENTORY/.test(value)
          ? 'Navigation'
          : 'Actions';
    groups[category].push(shortcut);
  }
  return categorizedShortcutLines(groups);
}

export function selectableOption(label: string, selected: boolean): SelectableOptionEntry {
  return {
    type: 'selectable-option',
    text: `${selected ? '› ' : '  '}${label}`,
    preserveSpacing: true,
    label,
    selected,
  };
}

function modalWidth(columns: number, maxWidth: number) {
  return Math.max(20, Math.min(maxWidth, columns - 4));
}

export function modalFrame(
  title: string,
  content: ModalContentEntry[],
  columns: number,
  accent: string,
  maxWidth = 64,
  headerContent?: string[],
): ModalFrameResult {
  const separateHeader = headerContent !== undefined;
  const width = modalWidth(columns, maxWidth);
  const innerWidth = width - 4;
  const lastContent = content.at(-1);
  const shortcutHint =
    typeof lastContent === 'string' &&
    /ENTER|ESC|CHOOSE|SELECT|FIELD|BACK|NEXT|CANCEL|CLOSE|QUIT|CONFIRM|TOGGLE|CTRL|SPACE|Y\/N/i.test(lastContent)
      ? lastContent
      : undefined;
  const modalContent = shortcutHint ? content.slice(0, -1) : content;
  const label = separateHeader ? '' : ` ${fitText(title, width - 5)} `;
  const top = separateHeader ? '' : `┌─${label}${'─'.repeat(Math.max(0, width - label.length - 3))}┐`;
  const body: ModalRenderedLine[] = modalContent.flatMap((entry) => {
    const row: ModalContentLine = typeof entry === 'string' ? { text: entry } : entry;
    const wrapped = row.preserveSpacing ? [row.text] : wrapText(row.text, innerWidth);
    return wrapped.map((line) => ({
      text: separateHeader
        ? line
        : `│ ${row.preserveSpacing ? line.padEnd(innerWidth) : fitColumn(line, innerWidth)} │`,
      bodyText: line,
      component: wrapped.length === 1 && row.text.length <= innerWidth ? row.type : undefined,
      label: row.label,
      options: row.options,
      selectedIndex: row.selectedIndex,
      focused: row.focused,
      selected: row.selected,
      alignRight: row.alignRight,
      compactChoices: row.compactChoices,
      color: row.color,
      bold: row.bold,
      dimColor: row.dimColor,
      borderColor: accent,
      selectInput: row.selectInput,
      mouseTarget: row.mouseTarget,
      block: row.block,
    }));
  });
  return {
    width,
    accent,
    panelTitle: separateHeader ? title : undefined,
    headerLines: (headerContent || []).flatMap((text) => wrapText(text, innerWidth).map((text) => ({ text }))),
    lines: separateHeader
      ? body
      : [
          { text: top, color: accent, bold: true },
          ...body,
          { text: `└${'─'.repeat(width - 2)}┘`, color: accent, bold: true },
        ],
    shortcuts: shortcutHint ? categorizeShortcutHint(shortcutHint.replaceAll(' | ', ' · ')) : [],
  };
}

const sleepingCatDreams = [
  ['', 'z'],
  [' z', ''],
  ['   Z', ''],
  ['    z', ''],
] as const;

export function compactSleepingCat(frame: number): string {
  const phase = frame % sleepingCatDreams.length;
  const [upper, lower] = sleepingCatDreams[phase];
  return `(-.-) ${' '.repeat(phase)}${(upper || lower).trimStart()}`;
}

export function loadingModal({
  message,
  frame,
  columns,
  maxRows,
}: {
  message: string;
  frame: number;
  columns: number;
  maxRows?: number;
}): ModalFrameResult {
  const maxWidth = 72;
  const innerWidth = modalWidth(columns, maxWidth) - 4;
  if (maxRows !== undefined && wrapText(message, innerWidth).length + 5 > maxRows) {
    return modalFrame(
      'LOADING',
      [
        { text: fitText(message, innerWidth), color: semantic.selected, bold: true },
        ...(maxRows >= 4 ? [{ text: compactSleepingCat(frame), color: semantic.accents.primary }] : []),
      ],
      columns,
      semantic.selected,
      maxWidth,
    );
  }
  const [upperDream, lowerDream] = sleepingCatDreams[frame % sleepingCatDreams.length];
  const leftPad = ' '.repeat(Math.floor((innerWidth - 16) / 2));
  const cat = [` /\\_/\\     ${upperDream}`, `(-.-  )___ ${lowerDream}`, ' (___/____)'];
  return modalFrame(
    'LOADING',
    [
      { text: message, color: semantic.selected, bold: true },
      ...cat.map((line) => ({ text: leftPad + line, color: semantic.accents.primary, preserveSpacing: true })),
    ],
    columns,
    semantic.selected,
    maxWidth,
  );
}

function fixedModalText(text: string, props: React.ComponentProps<typeof Text>, ref?: ModalElementRef) {
  return h(Box, { flexShrink: 0, ref }, h(Text, props, text));
}

function ChoiceGroup({
  line,
  rowRef,
  optionRefs = [],
}: {
  line: ChoiceGroupLine;
  rowRef?: ModalElementRef;
  optionRefs?: ModalElementRef[];
}) {
  const width = line.text.length;
  const borderColor = line.borderColor || semantic.accents.muted;
  if (line.compactChoices) {
    const content = line.bodyText ?? '';
    return h(
      Box,
      { width, height: 1, flexShrink: 0, ref: rowRef },
      fixedModalText('│ ', { backgroundColor: MODAL_BACKGROUND, color: borderColor }),
      ...line.options.map(({ label }, index) => {
        const active = line.selectedIndex === index;
        return h(
          Box,
          { key: index, marginLeft: index ? 1 : 0, flexShrink: 0, ref: optionRefs[index] },
          h(
            Text,
            {
              backgroundColor: active ? semantic.selected : MODAL_BACKGROUND,
              color: active ? semantic.selectedForeground : semantic.accents.neutral,
              bold: active && line.focused,
            },
            `[${label}]`,
          ),
        );
      }),
      fixedModalText(`${' '.repeat(Math.max(0, width - content.length - 4))} │`, {
        backgroundColor: MODAL_BACKGROUND,
        color: borderColor,
      }),
    );
  }
  const rightBorder = line.alignRight ? ' │' : '│';
  const contentWidth = Math.max(0, width - 2 - rightBorder.length);
  const buttonWidths = line.options.map((option) => choiceButtonWidth(option.label));
  const contentLength =
    line.label.length +
    buttonWidths.reduce((length, buttonWidth, index) => length + buttonWidth + Number(index > 0), 0);
  const padding = Math.max(0, contentWidth - contentLength);
  const vertical = (values: string[], textProps: React.ComponentProps<typeof Text>, cellWidth: number) =>
    h(
      Box,
      {
        flexDirection: 'column',
        width: cellWidth,
        height: 3,
        flexShrink: 0,
      },
      ...values.map((text, index) =>
        h(
          Text,
          {
            key: `choice-cell-${index}`,
            backgroundColor: MODAL_BACKGROUND,
            ...textProps,
          },
          text,
        ),
      ),
    );
  const options = line.options.flatMap((option, index) => {
    const active = index === line.selectedIndex;
    const label = choiceLabel(option.label);
    const buttonWidth = buttonWidths[index];
    const color = active ? option.color || semantic.accents.primary : semantic.accents.neutral;
    const frameColor = active ? color : semantic.accents.muted;
    return [
      ...(index ? [vertical([' ', ' ', ' '], { color: MODAL_BACKGROUND }, 1)] : []),
      h(
        Box,
        {
          key: `choice-button-${index}`,
          ref: optionRefs[index],
          flexDirection: 'column',
          width: buttonWidth,
          height: 3,
          flexShrink: 0,
        },
        h(Text, { backgroundColor: MODAL_BACKGROUND, color: frameColor }, `╭${'─'.repeat(buttonWidth - 2)}╮`),
        h(
          Text,
          {
            backgroundColor: MODAL_BACKGROUND,
            color,
            bold: active && line.focused,
          },
          `│ ${label} │`,
        ),
        h(Text, { backgroundColor: MODAL_BACKGROUND, color: frameColor }, `╰${'─'.repeat(buttonWidth - 2)}╯`),
      ),
    ];
  });
  const space = ' '.repeat(padding);
  const spacer = vertical([space, space, space], { color: MODAL_BACKGROUND }, padding);
  return h(
    Box,
    { ref: rowRef, width, height: 3, flexDirection: 'row' },
    vertical(['│ ', '│ ', '│ '], { color: borderColor }, 2),
    vertical(
      [' '.repeat(line.label.length), line.label, ' '.repeat(line.label.length)],
      { color: semantic.accents.label },
      line.label.length,
    ),
    line.alignRight ? spacer : null,
    ...options,
    line.alignRight ? null : spacer,
    vertical([rightBorder, rightBorder, rightBorder], { color: borderColor }, rightBorder.length),
  );
}

function SelectableOption({ line, rowRef }: { line: SelectableOptionLine; rowRef?: ModalElementRef }) {
  return h(
    Box,
    { width: line.text.length, flexDirection: 'row', ref: rowRef },
    fixedModalText('│ ', { backgroundColor: MODAL_BACKGROUND, color: line.borderColor }),
    fixedModalText(line.selected ? '› ' : '  ', {
      backgroundColor: MODAL_BACKGROUND,
      color: line.selected ? semantic.selected : MODAL_FOREGROUND,
      bold: line.selected,
    }),
    fixedModalText(fitColumn(line.label, line.bodyText.length - 2), {
      backgroundColor: MODAL_BACKGROUND,
      color: line.selected ? semantic.selected : MODAL_FOREGROUND,
      bold: line.selected,
    }),
    fixedModalText(' '.repeat(Math.max(0, line.text.length - 3 - line.bodyText.length)), {
      backgroundColor: MODAL_BACKGROUND,
      color: MODAL_BACKGROUND,
    }),
    fixedModalText('│', { backgroundColor: MODAL_BACKGROUND, color: line.borderColor }),
  );
}

function isChoiceGroupLine(line: ModalRenderedLine): line is ChoiceGroupLine {
  return (
    line.component === 'choice-group' &&
    typeof line.label === 'string' &&
    line.options !== undefined &&
    typeof line.selectedIndex === 'number' &&
    typeof line.focused === 'boolean'
  );
}

function isSelectableOptionLine(line: ModalRenderedLine): line is SelectableOptionLine {
  return (
    line.component === 'selectable-option' &&
    typeof line.label === 'string' &&
    typeof line.selected === 'boolean' &&
    typeof line.bodyText === 'string'
  );
}

function modalLineHeight(line: ModalRenderedLine): number {
  if (line.block) return line.block.height;
  return (isChoiceGroupLine(line) && !line.compactChoices) || (line.selectInput && !line.selectInput.compact) ? 3 : 1;
}

function modalSelect(line: ModalRenderedLine, compact: boolean, rowRef?: ModalElementRef) {
  const sides = compact ? (['middle'] as const) : (['top', 'middle', 'bottom'] as const);
  const width = line.text.length;
  const { primary, muted, label } = semantic.accents;
  return h(
    Box,
    { flexDirection: 'column', width, height: sides.length, flexShrink: 0, ref: rowRef },
    ...sides.map((side) =>
      h(
        Text,
        { key: side, color: line.borderColor, backgroundColor: MODAL_BACKGROUND },
        '│ ',
        h(SelectInput, {
          side,
          value: line.bodyText ?? '',
          width: width - 4,
          focused: Boolean(line.focused),
          compact,
          focusedColor: primary,
          unfocusedColor: muted,
          labelColor: label,
        }),
        ' │',
      ),
    ),
  );
}
function ModalLine({ line, choiceRefs }: { line: ModalRenderedLine; choiceRefs?: ChoiceGroupRefs | null }) {
  if (line.block) return h(Box, { ref: choiceRefs?.row, height: line.block.height, flexShrink: 0 }, line.block.content);
  const commonProps = {
    color: line.color || MODAL_FOREGROUND,
    backgroundColor: MODAL_BACKGROUND,
    bold: line.bold,
    dimColor: line.dimColor,
  };
  if (isChoiceGroupLine(line)) {
    return h(ChoiceGroup, { line, rowRef: choiceRefs?.row, optionRefs: choiceRefs?.options });
  }
  if (isSelectableOptionLine(line)) {
    return h(SelectableOption, { line, rowRef: choiceRefs?.row });
  }
  if (line.selectInput) return modalSelect(line, line.selectInput.compact, choiceRefs?.row);
  const content =
    line.text?.startsWith('│') && line.text.endsWith('│')
      ? h(
          Text,
          { backgroundColor: MODAL_BACKGROUND },
          h(Text, { color: line.borderColor }, '│'),
          h(Text, commonProps, line.text.slice(1, -1)),
          h(Text, { color: line.borderColor }, '│'),
        )
      : h(Text, commonProps, line.text || ' ');
  return choiceRefs?.row
    ? h(Box, { ref: choiceRefs.row, width: line.text?.length || 1, height: 1, flexShrink: 0 }, content)
    : content;
}

function selectPopover(
  modal: ModalFrameResult,
  left: number,
  fieldTop: number,
  fieldBottom: number,
  top: number,
  rows: number,
) {
  const menu = modal.selectMenu;
  if (!menu) return;
  const above = Math.max(top, Math.min(rows, fieldTop));
  const below = Math.max(top, Math.min(rows, fieldBottom));
  const width = modal.width - 4;
  const inner = width - 4;
  const needsDetailRow = menu.items.some(({ title, detail }) => detail && title.length + detail.length + 5 > inner);
  const empty = !menu.items.length && menu.emptyLabel;
  const fullHeight = (empty ? 1 : menu.items.length * (needsDetailRow ? 2 : 1)) + 2;
  const useAbove = rows - below < fullHeight && above - top > rows - below;
  const anchorRoom = useAbove ? above - top : rows - below;
  const room = anchorRoom || rows - top;
  const bordered = room >= 3;
  const bodyRows = Math.max(1, room - (bordered ? 2 : 0));
  const itemHeight = needsDetailRow && bodyRows >= 2 ? 2 : 1;
  const count = Math.min(menu.items.length, Math.floor(bodyRows / itemHeight));
  const first = Math.max(0, Math.min(menu.index - count + 1, menu.items.length - count));
  const height = (empty ? 1 : count * itemHeight) + (bordered ? 2 : 0);
  const x = left + 2;
  const y = !anchorRoom ? top : useAbove ? above - height : below;
  const regions: DashboardMouseRegion[] = [];
  const parts = [];
  const frame = (start: string, end: string, more: string) =>
    h(
      Text,
      { key: start, backgroundColor: MODAL_BACKGROUND, color: semantic.accents.primary },
      `${start}${'─'.repeat(width - 2 - more.length)}${more}${end}`,
    );
  if (bordered) parts.push(frame('╭', '╮', first ? ' ↑ ' : ''));
  if (empty)
    parts.push(
      h(
        Text,
        { key: 'empty', backgroundColor: MODAL_BACKGROUND, color: semantic.accents.muted },
        `│ ${fitColumn(empty, inner)} │`,
      ),
    );
  for (let index = first; index < first + count; index += 1) {
    const { title, detail, color: itemColor } = menu.items[index];
    const active = menu.index === index;
    const color = active ? semantic.selected : (itemColor ?? MODAL_FOREGROUND);
    const marker = active ? '› ' : '  ';
    const line = (text: string) => `│ ${text.padEnd(inner)} │`;
    const label = itemHeight === 1 && detail ? `${title} · ${detail}` : title;
    parts.push(
      h(
        Text,
        { key: index, backgroundColor: MODAL_BACKGROUND, color, bold: active },
        line(marker + fitText(label, inner - 2)),
      ),
    );
    if (itemHeight === 2) {
      parts.push(
        h(
          Text,
          { key: `directory-${index}`, backgroundColor: MODAL_BACKGROUND, color, dimColor: !active },
          line(`  ${fitText(detail, inner - 2)}`),
        ),
      );
    }
    const start = y + Number(bordered) + (index - first) * itemHeight;
    regions.push({
      left: x + 1,
      right: x + width,
      top: start + 1,
      bottom: start + itemHeight,
      target: { type: 'modal-option', group: menu.group, index },
      scroll: menu.move,
    });
  }
  if (bordered) parts.push(frame('╰', '╯', first + count < menu.items.length ? ' ↓ ' : ''));
  regions.push({
    left: x + 1,
    right: x + width,
    top: y + 1,
    bottom: y + height,
    target: { type: 'modal-select', action: 'surface' },
    scroll: menu.move,
  });
  return {
    regions,
    element: h(
      Box,
      { position: 'absolute', top: y, left: x, width, flexDirection: 'column', overflow: 'hidden' },
      ...parts,
    ),
  };
}

type ModalOverlayProps = {
  modal: ModalFrameResult;
  columns: number;
  rows: number;
  mouse?: DashboardMouseRegions;
  backgroundRows: number;
  fullScreen?: boolean;
  interactive?: boolean;
};

export function ModalOverlay(props: ModalOverlayProps) {
  const { modal } = props;
  return h(ModalViewport, { ...props, key: modal.panelTitle ?? modal.lines[0]?.text });
}

function ModalViewport({
  modal,
  columns,
  rows,
  mouse,
  backgroundRows,
  fullScreen = false,
  interactive = true,
}: ModalOverlayProps) {
  const shortcutsRows = modal.shortcuts.length ? wrappedShortcutLines(modal.shortcuts, modal.width).length + 5 : 0;
  let contentRows = modal.panelTitle ? modal.headerLines.length + 3 : 0;
  let focusedRow: { top: number; bottom: number; choice?: number } | undefined;
  let inputRow: typeof focusedRow;
  let fieldRow: typeof focusedRow;
  for (const line of modal.lines) {
    const start = contentRows;
    contentRows += modalLineHeight(line);
    const target = line.mouseTarget;
    if (target?.type === 'modal-select' && target.action === 'toggle' && target.group === modal.selectMenu?.group) {
      fieldRow = { top: start, bottom: contentRows };
    }
    if ((line.focused && line.selectInput) || line.bodyText?.includes('▏')) {
      inputRow = { top: start, bottom: contentRows };
    } else if ((line.focused && line.selectedIndex !== -1) || line.selected || line.bodyText?.startsWith('› ')) {
      focusedRow = { top: start, bottom: contentRows, choice: line.selectedIndex };
    }
  }
  const modalHeight = contentRows + Number(Boolean(modal.panelTitle)) + shortcutsRows;
  // Keep the screen controls clear unless doing so leaves too little room to use the dialog.
  const minimumRows = Math.min(modalHeight, fullScreen ? 3 : 10);
  const boundary = Math.min(backgroundRows, Math.max(0, rows - minimumRows));
  const top = fullScreen ? boundary : Math.max(boundary, Math.floor((rows - modalHeight) / 2));
  const availableRows = rows - top;
  const clipped = modalHeight > availableRows;
  const showScrollHint = clipped && availableRows > 1;
  const viewportRows = Math.min(modalHeight, availableRows - Number(showScrollHint));
  const maxOffset = Math.max(0, modalHeight - viewportRows);
  const focus = fieldRow ?? inputRow ?? focusedRow;
  const [page, setPage] = React.useState<{ offset: number; viewportRows?: number; focus?: typeof focus }>({
    offset: 0,
  });
  let offset = Math.min(page.offset, maxOffset);
  if (
    focus?.top !== page.focus?.top ||
    focus?.bottom !== page.focus?.bottom ||
    focus?.choice !== page.focus?.choice ||
    viewportRows !== page.viewportRows
  ) {
    // When opening a confirmation, show its explanation before its default button.
    if (focus && (focus.choice === undefined || page.focus))
      offset = Math.max(0, Math.min(maxOffset, focus.top, Math.max(offset, focus.bottom - viewportRows)));
    setPage({ offset, viewportRows, focus });
  } else if (offset !== page.offset) {
    setPage({ ...page, offset });
  }
  const move = (delta: number) =>
    setPage((current) => {
      const next = Math.max(0, Math.min(maxOffset, current.offset + delta));
      return next === current.offset ? current : { ...current, offset: next };
    });
  const { isRawModeSupported } = useStdin();
  useInput(
    (_input, key) => {
      if (key.shift && (key.upArrow || key.downArrow)) move(key.upArrow ? -1 : 1);
    },
    { isActive: interactive && clipped && isRawModeSupported && !modal.selectMenu },
  );
  const left = Math.max(0, Math.floor((columns - modal.width) / 2));
  const popover = modal.selectMenu
    ? selectPopover(
        modal,
        left,
        top + (fieldRow?.top ?? contentRows) - offset,
        top + (fieldRow?.bottom ?? contentRows) - offset,
        boundary,
        rows,
      )
    : undefined;
  const owner = fullScreen ? 'contribution-screen' : 'modal';
  const choiceRefs = React.useRef<Array<ChoiceGroupRefs | null>>([]);
  choiceRefs.current.length = modal.lines.length;
  for (const [lineIndex, line] of modal.lines.entries()) {
    if (
      !modal.panelTitle &&
      (line.mouseTarget ||
        line.block?.targets?.length ||
        line.block?.scroll ||
        (line.options?.length && typeof line.bodyText === 'string'))
    ) {
      const current = choiceRefs.current[lineIndex];
      choiceRefs.current[lineIndex] = {
        row: current?.row || React.createRef<DOMElement>(),
        options: isChoiceGroupLine(line)
          ? line.options.map((_, index) => current?.options[index] || React.createRef<DOMElement>())
          : [],
      };
    } else {
      choiceRefs.current[lineIndex] = null;
    }
  }
  React.useLayoutEffect(() => {
    if (!interactive || !mouse) return;
    const regions: DashboardMouseRegion[] = [];
    const scrollRegions: DashboardScrollRegion[] = [];
    if (!modal.panelTitle) {
      for (const [lineIndex, line] of modal.lines.entries()) {
        const refs = choiceRefs.current[lineIndex];
        const row = refs?.row.current;
        if (!row) continue;
        const rowLayout = measureElement(row);
        if (line.block?.scroll) {
          scrollRegions.push({
            left: rowLayout.x + 1,
            right: Math.min(columns, rowLayout.x + line.block.scroll.width),
            top: rowLayout.y + 1,
            bottom: rowLayout.y + rowLayout.clientHeight,
            move: line.block.scroll.move,
          });
        }
        if (line.block?.targets) {
          for (const { row, width, target } of line.block.targets) {
            const y = rowLayout.y + row + 1;
            regions.push({
              left: rowLayout.x + 1,
              right: Math.min(columns, rowLayout.x + width),
              top: y,
              bottom: y,
              target,
            });
          }
          continue;
        }
        if (line.mouseTarget) {
          const inset = line.selectInput ? 2 : 0;
          regions.push({
            left: rowLayout.x + inset + 1,
            right: Math.min(columns, rowLayout.x + rowLayout.clientWidth - inset),
            top: rowLayout.y + 1,
            bottom: rowLayout.y + rowLayout.clientHeight,
            target: line.mouseTarget,
          });
          continue;
        }
        if (!line.options?.length || typeof line.bodyText !== 'string') continue;
        const bodyOffset = typeof line.text === 'string' ? line.text.indexOf(line.bodyText) : -1;
        for (const [index, option] of line.options.entries()) {
          const label = option.label;
          const target: DashboardMouseTarget = option.mouseTarget ?? { type: 'modal-choice', index };
          const node = refs?.options[index]?.current;
          if (node) {
            const optionLayout = measureElement(node);
            const visibleWidth = Math.max(
              0,
              Math.min(
                optionLayout.clientWidth,
                rowLayout.x + rowLayout.clientWidth - optionLayout.x,
                columns - optionLayout.x,
              ),
            );
            if (visibleWidth && optionLayout.clientHeight)
              regions.push({
                left: optionLayout.x + 1,
                right: optionLayout.x + visibleWidth,
                top: optionLayout.y + 1,
                bottom: optionLayout.y + optionLayout.clientHeight,
                target,
              });
            continue;
          }
          const outline = choiceOutline(label);
          const offset = line.bodyText.indexOf(outline);
          if (bodyOffset < 0 || offset < 0) continue;
          const start = rowLayout.x + bodyOffset + offset;
          const visibleWidth = Math.max(
            0,
            Math.min(outline.length, rowLayout.clientWidth - bodyOffset - offset, columns - start),
          );
          if (visibleWidth)
            regions.push({
              left: start + 1,
              right: start + visibleWidth,
              top: rowLayout.y + 1,
              bottom: rowLayout.y + rowLayout.clientHeight,
              target,
            });
        }
      }
    }
    const clip = <T extends DashboardMouseRegion | DashboardScrollRegion>(region: T) => ({
      ...region,
      top: Math.max(top + 1, region.top - offset),
      bottom: Math.min(top + viewportRows, region.bottom - offset),
    });
    const inViewport = <T extends DashboardMouseRegion | DashboardScrollRegion>(items: T[]) =>
      items.map(clip).filter(({ top, bottom, left, right }) => top <= bottom && left <= right);
    const surface = {
      left: left + 1,
      right: Math.min(columns, left + modal.width),
      top: top + 1,
      bottom: fullScreen || clipped ? rows : top + viewportRows,
    };
    const scroll = clipped ? move : modal.scroll;
    const visibleRegions = inViewport(regions);
    const visibleScroll = inViewport(scrollRegions);
    if (!fullScreen) {
      for (const region of visibleRegions) region.scroll ??= scroll;
      // Even an informational dialog must own pointer input until it closes.
      visibleRegions.push({ ...surface, target: { type: 'modal-select', action: 'surface' }, scroll });
    }
    mouse.replace(
      owner,
      popover
        ? [
            ...popover.regions,
            ...visibleRegions.filter(
              ({ target }) =>
                target.type === 'modal-select' &&
                target.action === 'toggle' &&
                target.group === modal.selectMenu?.group,
            ),
            {
              left: 1,
              right: columns,
              top: 1,
              bottom: rows,
              target: { type: 'modal-select', action: 'dismiss' },
            },
          ]
        : visibleRegions,
    );
    if (fullScreen)
      mouse.setScrollRegions(
        popover
          ? popover.regions.flatMap(({ scroll, left, right, top, bottom }) =>
              scroll ? [{ left, right, top, bottom, move: scroll }] : [],
            )
          : scroll
            ? [...visibleScroll, { ...surface, move: scroll }]
            : visibleScroll,
      );
    return () => {
      mouse.replace(owner, []);
      if (fullScreen) mouse.setScrollRegions([]);
    };
  });
  const content = h(
    Box,
    { width: modal.width, flexDirection: 'column', flexShrink: 0 },
    modal.panelTitle
      ? h(
          Panel,
          {
            title: modal.panelTitle,
            width: modal.width,
            color: modal.accent,
            backgroundColor: MODAL_BACKGROUND,
            separateHeader: true,
            headerContent: modal.headerLines.map((line, index) => h(ModalLine, { key: `modal-header-${index}`, line })),
          },
          ...modal.lines.map((line, index) =>
            h(ModalLine, {
              key: `modal-line-${index}`,
              line,
              choiceRefs: choiceRefs.current[index] || undefined,
            }),
          ),
        )
      : modal.lines.flatMap((line, index) => [
          ...(fullScreen && index === modal.lines.length - 1 && availableRows > modalHeight
            ? Array.from({ length: availableRows - modalHeight }, (_, row) =>
                h(ModalLine, {
                  key: `screen-fill-${row}`,
                  line: { text: `│${' '.repeat(modal.width - 2)}│`, borderColor: modal.accent },
                }),
              )
            : []),
          h(ModalLine, {
            key: `modal-line-${index}`,
            line,
            choiceRefs: choiceRefs.current[index] || undefined,
          }),
        ]),
    ...(modal.shortcuts.length
      ? [
          h(Text, { key: 'modal-shortcuts-gap', backgroundColor: MODAL_BACKGROUND }, ' '.repeat(modal.width)),
          h(ShortcutsPanel, {
            key: 'modal-shortcuts',
            lines: modal.shortcuts,
            width: modal.width,
            color: modal.accent,
            backgroundColor: MODAL_BACKGROUND,
          }),
        ]
      : []),
  );
  const frame = h(
    Box,
    {
      position: 'absolute',
      top,
      left,
      width: Math.min(columns, modal.width),
      flexDirection: 'column',
      overflow: 'hidden',
    },
    h(
      Box,
      {
        width: modal.width,
        height: fullScreen && !clipped ? availableRows : viewportRows,
        flexDirection: 'column',
        flexShrink: 0,
        contentOffsetY: offset,
        overflow: 'hidden',
        backgroundColor: MODAL_BACKGROUND,
      },
      content,
    ),
    showScrollHint
      ? h(
          Text,
          { color: semantic.accents.label, backgroundColor: MODAL_BACKGROUND },
          fitColumn(` ${offset > 0 ? '↑' : ' '} ${offset < maxOffset ? '↓' : ' '} Shift+↑/↓ scroll`, modal.width),
        )
      : null,
  );
  return popover ? h(React.Fragment, null, frame, popover.element) : frame;
}
