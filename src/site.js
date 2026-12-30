export const pages = [
  { id: 'index', title: 'Home' },
  { id: 'people', title: 'People' },
  { id: 'research', title: 'Research' },
  { id: 'publications', title: 'Publications' }
]

export const defaultAddress = [
  'IBK Communication Center, Bldg #64',
  'Seoul National University',
  '1 Gwanak-ro, Gwanak-gu, Seoul, Korea'
]

export function pagePath(id) {
  return id === 'index' ? '/' : '/' + id
}
