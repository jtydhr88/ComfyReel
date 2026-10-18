import { stroke } from '../ui/icons'

type P = { size?: number }

export const IconCamera = ({ size = 18 }: P) => stroke(size, <><rect x="2.5" y="6" width="10.5" height="8.5" rx="1.5" /><path d="M13 9l4.5-2.5v7.5L13 11.5" /></>)
export const IconSun = ({ size = 18 }: P) => stroke(size, (
  <>
    <circle cx="10" cy="10" r="3.2" />
    <path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M4.7 15.3l1.4-1.4M13.9 6.1l1.4-1.4" />
  </>
))
export const IconPerson = ({ size = 18 }: P) => stroke(size, <><circle cx="10" cy="5" r="2.2" /><path d="M6.5 17.5l1-6.5h5l1 6.5M7 11l-1.5-3.5h9L13 11" /></>)
export const IconBlocking = ({ size = 18 }: P) => stroke(size, <><circle cx="10" cy="5" r="2" /><path d="M7 16.5l1-5.5h4l1 5.5" /><ellipse cx="10" cy="16.5" rx="6.5" ry="1.8" /></>)
export const IconTimer = ({ size = 18 }: P) => stroke(size, <><circle cx="10" cy="11" r="6" /><path d="M10 8v3l2 1.5M8 2.5h4" /></>)
export const IconPanelRight = ({ size = 18 }: P) => stroke(size, <><rect x="3" y="3.5" width="14" height="13" rx="2" /><path d="M12.5 3.5v13" /></>)
export const IconExport = ({ size = 16 }: P) => stroke(size, <path d="M10 12.5V3M6.5 6.5L10 3l3.5 3.5M4 11v4a1.5 1.5 0 001.5 1.5h9A1.5 1.5 0 0016 15v-4" />)
export const IconDownload = ({ size = 16 }: P) => stroke(size, <path d="M10 3v9.5M6.5 9L10 12.5 13.5 9M4 14v1.5A1.5 1.5 0 005.5 17h9a1.5 1.5 0 001.5-1.5V14" />)
export const IconPlay = ({ size = 16 }: P) => (
  <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden><path d="M6 4.2v11.6a.8.8 0 001.2.7l9-5.8a.8.8 0 000-1.4l-9-5.8A.8.8 0 006 4.2z" fill="currentColor" /></svg>
)
export const IconPause = ({ size = 16 }: P) => (
  <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden>
    <rect x="5" y="4" width="3.5" height="12" rx="1" fill="currentColor" />
    <rect x="11.5" y="4" width="3.5" height="12" rx="1" fill="currentColor" />
  </svg>
)
export const IconEyeOff = ({ size = 14 }: P) => stroke(size, <><path d="M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10z" /><path d="M3.5 3.5l13 13" /></>)
export const IconEnter = ({ size = 14 }: P) => stroke(size, <path d="M11.5 5.5l4.5 4.5-4.5 4.5M16 10H6M4 4v12" />)
export const IconFolder = ({ size = 16 }: P) => stroke(size, <path d="M2.5 5.5A1.5 1.5 0 014 4h3.5l1.5 2h7A1.5 1.5 0 0117.5 7.5v7a1.5 1.5 0 01-1.5 1.5H4a1.5 1.5 0 01-1.5-1.5z" />)
export const IconMove = ({ size = 16 }: P) => stroke(size, <path d="M10 2.5v15M2.5 10h15M7.5 5L10 2.5 12.5 5M7.5 15l2.5 2.5 2.5-2.5M5 7.5L2.5 10 5 12.5M15 7.5l2.5 2.5-2.5 2.5" />)
export const IconAnnotate = ({ size = 18 }: P) => stroke(size, <><path d="M3 16.5c2.5-.5 3.5-2.5 5-2.5s1.5 2 3.5 2 3-1.5 5-3" /><path d="M11.5 3.5l3 3-6 6H5.5v-3z" /></>)
export const IconCursor = ({ size = 18 }: P) => stroke(size, <path d="M5 3l10 6.5-4.5 1.2 2.8 4.8-1.8 1-2.8-4.8L5 15z" />)
export const IconPenLine = ({ size = 18 }: P) => stroke(size, <path d="M3 15c3-6 5-8 7-8 2.5 0 .5 6 3 6 1.5 0 2.5-2 4-5" />)
export const IconSquare = ({ size = 18 }: P) => stroke(size, <rect x="3.5" y="3.5" width="13" height="13" rx="1" />)
export const IconEraser = ({ size = 18 }: P) => stroke(size, (
  <>
    <path d="M8 16.5h8.5M3.6 12.1l7.8-7.8a1.5 1.5 0 012.1 0l2.2 2.2a1.5 1.5 0 010 2.1L9.4 15a2 2 0 01-2.8 0l-3-3z" />
    <path d="M7.3 8.4l4.3 4.3" />
  </>
))
