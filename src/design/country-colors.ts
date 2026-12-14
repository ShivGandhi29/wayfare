/**
 * Approximate primary/dominant flag colour per ISO 3166-1 alpha-2 country
 * code, keyed from the destination's country picker selection. These are
 * illustrative, not official flag-spec hex values -- the goal is "the hero
 * reads as that country," not colour-matching accuracy. Countries missing
 * here fall back to the destination's own rotating accent (see
 * `heroColorsFor` below), so an unmapped or unset country degrades
 * gracefully rather than rendering something wrong.
 */
export const COUNTRY_ACCENTS: Record<string, string> = {
  // Europe
  FR: '#0055a4',
  IT: '#008c45',
  ES: '#aa151b',
  PT: '#da291c',
  DE: '#dd0000',
  GB: '#00247d',
  IE: '#169b62',
  NL: '#21468b',
  BE: '#ed2939',
  CH: '#d52b1e',
  AT: '#ed2939',
  GR: '#0d5eaf',
  TR: '#e30a17',
  SE: '#006aa7',
  NO: '#ef2b2d',
  DK: '#c8102e',
  FI: '#002f6c',
  IS: '#02529c',
  PL: '#dc143c',
  CZ: '#11457e',
  HU: '#ce2939',
  RO: '#002b7f',
  BG: '#00966e',
  HR: '#171796',
  RS: '#c6363c',
  UA: '#005bbb',
  RU: '#0039a6',
  MT: '#cf142b',
  LU: '#00a1de',
  MC: '#ce1126',

  // Asia
  JP: '#bc002d',
  CN: '#de2910',
  KR: '#cd2e3a',
  TH: '#a51931',
  VN: '#da251d',
  ID: '#ce1126',
  MY: '#010066',
  SG: '#ee2536',
  PH: '#0038a8',
  IN: '#ff9933',
  NP: '#dc143c',
  LK: '#8d153a',
  MV: '#d21034',
  PK: '#01411c',
  BD: '#006a4e',
  AE: '#00732f',
  SA: '#006c35',
  QA: '#8d1b3d',
  IL: '#0038b8',
  JO: '#ce1126',
  LB: '#ed1c24',
  KH: '#e00025',
  LA: '#002868',
  MM: '#34b233',
  MN: '#da2032',
  KZ: '#00afca',
  GE: '#ff0000',
  AM: '#d90012',
  AZ: '#0092bc',
  TW: '#fe0000',
  HK: '#de2910',

  // Oceania
  AU: '#00247d',
  NZ: '#00247d',
  FJ: '#002868',

  // Americas
  US: '#3c3b6e',
  CA: '#ff0000',
  MX: '#006847',
  BR: '#009739',
  AR: '#75aadb',
  CL: '#0033a0',
  PE: '#d91023',
  CO: '#fcd116',
  EC: '#ffdd00',
  BO: '#d52b1e',
  UY: '#0038a8',
  PY: '#d52b1e',
  VE: '#00247d',
  CR: '#ce1126',
  PA: '#005293',
  CU: '#002a8f',
  DO: '#002d62',
  JM: '#009b3a',
  BS: '#00778b',
  GT: '#4997d0',
  HN: '#0073cf',
  NI: '#0067c6',
  SV: '#0047ab',

  // Africa
  EG: '#ce1126',
  MA: '#c1272d',
  ZA: '#007a4d',
  KE: '#bb0000',
  TZ: '#1eb53a',
  NG: '#008751',
  GH: '#ce1126',
  ET: '#078930',
  TN: '#e70013',
  SN: '#00853f',
  UG: '#fcdc04',
  ZW: '#319208',
  NA: '#003580',
  BW: '#75aadb',
  MU: '#ea2839',
  SC: '#003f87',
  RW: '#00a1de',
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function rgbToHex([r, g, b]: [number, number, number]): string {
  return (
    '#' +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
      .join('')
  )
}

function mix(a: string, b: string, t: number): string {
  const [ar, ag, ab] = hexToRgb(a)
  const [br, bg, bb] = hexToRgb(b)
  return rgbToHex([ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t])
}

/**
 * The hero renders white text over whatever this returns, so a pale flag
 * colour (gold, sky blue, white-heavy flags) would wash out "Trip dates,"
 * the countdown number, etc. if used raw. Blending toward black guarantees
 * enough depth for legible white text regardless of how light the source
 * colour is, and gives the two gradient stops (lighter top, deeper bottom --
 * "a soft gradient going to the top") without needing per-country tuning.
 */
export function heroColorsFor(countryCode: string | null | undefined, fallback: string): [string, string] {
  const base = (countryCode && COUNTRY_ACCENTS[countryCode]) || fallback
  const top = mix(base, '#000000', 0.12)
  const bottom = mix(base, '#000000', 0.38)
  return [top, bottom]
}
