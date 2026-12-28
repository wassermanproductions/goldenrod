/** Test hooks. Everything here is inert unless GOLDENROD_E2E=1 is set in the environment. */
export const E2E = process.env.GOLDENROD_E2E === '1'
/** Read at call time so a test can change the answer between dialogs. */
export const e2eDialogPath = (): string | null => process.env.GOLDENROD_DIALOG_PATH || null
export function e2eConfirm(count: number, cancelId: number): number {
  const n = Number.parseInt(process.env.GOLDENROD_CONFIRM ?? '', 10)
  return Number.isInteger(n) && n >= 0 && n < count ? n : cancelId
}
