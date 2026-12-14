import type { useAppTheme } from './theme'

export const SEVERITY_LABELS: Record<string, string> = { info: 'Heads up', warn: 'Warning', blocker: 'Blocker' }

export type SeverityColors = { bg: string; fg: string }

/** warn is the fallback -- matches the column's own schema default for a severity value the badge doesn't recognize. */
export function severityColors(colors: ReturnType<typeof useAppTheme>['colors'], severity: string): SeverityColors {
  if (severity === 'blocker') return { bg: colors.blockerBg, fg: colors.blocker }
  if (severity === 'info') return { bg: colors.infoBg, fg: colors.info }
  return { bg: colors.warnBg, fg: colors.warn }
}
