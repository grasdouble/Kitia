'use strict';

import { Box, Text } from 'ink';
import React, { useEffect, useState } from 'react';

import { idleMascotPose, scheduleMascotAnimation, sittingCat, type MascotActivity } from '../../presentation/mascot.js';
import { DASHBOARD_THEME } from '../colors.js';
import { fitText } from '../helpers.mjs';

export const DASHBOARD_HEADER_ROWS = 5;
const sittingCatFrame = sittingCat.map((line) => `     ${line}`);
const winkingCatFrame = [sittingCatFrame[0], '      (=o.-=)', ...sittingCatFrame.slice(2)];
const lickingCatFrames = [
  ['       /\\_/\\', '      (=-.-=)', '      /: v( )   )', '     / .| . \\  /', '     \\__|_|__/_/'],
  ['       /\\_/\\', '      (=-.-=)', '      /: -( )   )', '     / .| . \\  /', '     \\__|_|__/_/'],
];
const scratchingCatFrames = [
  ['       /\\_/\\', '      (=o.-=)()', '      /:>^< /   )', '     / .| ./ \\ /', '     \\__|_|__/_/'],
  ['       /\\_/\\ ()', '      (=o.-=) /', '      /:>^< /   )', '     / .| ./ \\ /', '     \\__|_|__/_/'],
];

export function dashboardCatArt(activity: MascotActivity, frame: number): string[] {
  if (activity === 'lick') return lickingCatFrames[frame];
  if (activity === 'scratch') return scratchingCatFrames[frame];
  return activity === 'wink' ? winkingCatFrame : sittingCatFrame;
}

const h = React.createElement;
const brandGap = 1;
const kitiaWordmark = [
  '██ ▄█▀  ████  ██████  ████  ▄█▀▀█▄',
  '███▀     ██     ██     ██   ██▄▄██',
  '██▀█▄   ▄██▄    ██    ▄██▄  ██▀▀██',
  '▀▀  ▀▀  ▀▀▀▀    ▀▀    ▀▀▀▀  ▀▀  ▀▀',
];
const titleColorStops = DASHBOARD_THEME.titleGradientStops;
const titleColors = Array.from({ length: 96 }, (_, index) => {
  const segment = Math.floor(index / 32);
  const start = titleColorStops[segment];
  const end = titleColorStops[(segment + 1) % titleColorStops.length];
  return `#${start
    .map((channel, component) =>
      Math.round(channel + ((end[component] - channel) * (index % 32)) / 32)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
});

function AnimatedTitle({ width, versionLabel, phase }: { width: number; versionLabel: string; phase: number }) {
  const pixelTitle = width >= kitiaWordmark[0].length;
  return h(
    Box,
    { width, flexDirection: 'column' },
    ...(pixelTitle
      ? kitiaWordmark.map((line, row) =>
          h(
            Text,
            { key: row },
            ...Array.from(line, (character, column) =>
              h(
                Text,
                {
                  key: column,
                  color: titleColors[(phase + column * 2 + row * 3) % titleColors.length],
                },
                character,
              ),
            ),
          ),
        )
      : [
          h(
            Text,
            { key: 'compact', color: DASHBOARD_THEME.semantic.accents.primary, bold: true },
            fitText('KITIA', width),
          ),
        ]),
    h(Text, { color: DASHBOARD_THEME.semantic.accents.primary }, fitText(`Version ${versionLabel}`, width)),
  );
}

function AnimatedBrand({
  art,
  catWidth,
  textWidth,
  versionLabel,
}: {
  art: string[];
  catWidth: number;
  textWidth: number;
  versionLabel: string;
}) {
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setPhase((value) => (value + 1) % titleColors.length), 60);
    return () => clearInterval(timer);
  }, []);
  return h(
    Box,
    { flexDirection: 'row', height: DASHBOARD_HEADER_ROWS, flexShrink: 0 },
    h(
      Box,
      { width: catWidth, marginRight: brandGap, flexDirection: 'column' },
      ...art.map((line, row) =>
        h(
          Text,
          { key: row, bold: true, wrap: 'truncate-end' },
          ...Array.from(line.slice(0, catWidth), (character, column) =>
            h(
              Text,
              {
                key: column,
                color: titleColors[(phase + column * 2 + row * 3) % titleColors.length],
              },
              character,
            ),
          ),
        ),
      ),
    ),
    h(AnimatedTitle, { width: textWidth, versionLabel, phase }),
  );
}

export function DashboardHeader({
  versionLabel,
  columns,
  compact = false,
}: {
  versionLabel: string;
  columns: number;
  compact?: boolean;
}) {
  const [grooming, setGrooming] = useState(idleMascotPose);
  const availableWidth = Math.max(1, columns - 2);
  const catWidth = Math.min(18, Math.max(1, availableWidth - 3));
  const textWidth = Math.max(1, availableWidth - catWidth - brandGap);
  useEffect(() => (compact ? undefined : scheduleMascotAnimation(setGrooming)), [compact]);
  if (compact)
    return h(
      Text,
      { color: DASHBOARD_THEME.semantic.accents.primary, bold: true },
      fitText(`Kitia · Version ${versionLabel}`, availableWidth),
    );
  const art = dashboardCatArt(grooming.activity, grooming.frame);
  return h(AnimatedBrand, { art, catWidth, textWidth, versionLabel });
}
