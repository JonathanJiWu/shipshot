/**
 * Backdrops. Each project can override `glow` and `glowAt` to give its shot its own light.
 *
 *   background  CSS background of the canvas, under the glows
 *   dots        colour of the faint dot grid
 *   glow        two glow colours: [main, secondary]
 *   glowAt      where they sit: [x y, x y] as CSS positions
 *   chrome      'dark' or 'light' window frames
 */
export const themes = {
  /** Near-black with a green cast: instrument panels at night. */
  night: {
    background: 'linear-gradient(160deg, #0d1712 0%, #070c09 55%, #040705 100%)',
    dots: 'rgb(150 255 180 / 0.075)',
    glow: ['rgb(60 200 120 / 0.22)', 'rgb(60 200 120 / 0.10)'],
    glowAt: ['28% 18%', '86% 92%'],
    chrome: 'dark',
  },
  /** Neutral blue-grey. */
  slate: {
    background: 'linear-gradient(160deg, #171b24 0%, #0e1118 55%, #08090d 100%)',
    dots: 'rgb(190 205 255 / 0.07)',
    glow: ['rgb(90 150 255 / 0.22)', 'rgb(60 200 200 / 0.12)'],
    glowAt: ['26% 16%', '84% 90%'],
    chrome: 'dark',
  },
  /** Warm off-white, for light portfolios. */
  paper: {
    background: 'linear-gradient(160deg, #f7f5f0 0%, #eeebe3 60%, #e5e1d7 100%)',
    dots: 'rgb(70 60 40 / 0.09)',
    glow: ['rgb(255 190 120 / 0.38)', 'rgb(120 170 255 / 0.26)'],
    glowAt: ['24% 14%', '86% 88%'],
    chrome: 'light',
  },
};

/** The theme a config names (or gives), with the project's own glow applied. */
export function resolveTheme(theme, project = {}) {
  const base = typeof theme === 'string' ? themes[theme] : { ...themes.night, ...theme };
  if (!base) throw new Error(`Unknown theme "${theme}". Use one of: ${Object.keys(themes).join(', ')}, or an object.`);
  const glow = project.glow ? [].concat(project.glow) : base.glow;
  const glowAt = project.glowAt ? [].concat(project.glowAt) : base.glowAt;
  return {
    ...base,
    glow: [glow[0] ?? base.glow[0], glow[1] ?? glow[0] ?? base.glow[1]],
    glowAt: [glowAt[0] ?? base.glowAt[0], glowAt[1] ?? base.glowAt[1]],
  };
}
