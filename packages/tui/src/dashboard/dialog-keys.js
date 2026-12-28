// What the up and down arrows ask inside a dialog: -1, 1 or 0. With Shift they scroll the dialog instead.
export function verticalStep({ shift, downArrow, upArrow }) {
  return shift ? 0 : Number(Boolean(downArrow)) - Number(Boolean(upArrow));
}
