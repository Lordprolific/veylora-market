export function workspaceProfileStorageKey(address: string | null) {
  return address && /^0x[0-9a-f]{40}$/i.test(address)
    ? 'veylora:workspace-profile:v2:' + address.toLowerCase()
    : null
}
export const workspaceIcons = ['veylora', 'orbit', 'moon', 'spark', 'gem', 'compass'] as const
export type WorkspaceIcon = typeof workspaceIcons[number]
export const workspaceThemes = ['classic', 'graphite', 'porcelain'] as const
export type WorkspaceTheme = typeof workspaceThemes[number]
export type WorkspaceProfile = { name: string; icon: WorkspaceIcon; photo: string | null; theme: WorkspaceTheme }
const blank: WorkspaceProfile = { name: '', icon: 'veylora', photo: null, theme: 'classic' }
const photoPattern = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/

export function cleanWorkspaceName(name: string) {
  return [...name.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, '').trim().replace(/\s+/g, ' ')].slice(0, 32).join('')
}

export function decodeWorkspaceProfile(saved: string | null): WorkspaceProfile {
  try {
    const value = JSON.parse(saved ?? 'null')
    if (!value || typeof value !== 'object') return blank
    return {
      name: typeof value.name === 'string' ? cleanWorkspaceName(value.name) : '',
      icon: workspaceIcons.includes(value.icon) ? value.icon : 'veylora',
      theme: workspaceThemes.includes(value.theme) ? value.theme : 'classic',
      photo: typeof value.photo === 'string' && value.photo.length <= 120_000 && photoPattern.test(value.photo) ? value.photo : null,
    }
  } catch {
    return blank
  }
}

export function readWorkspaceProfile(storageKey: string) {
  try { return decodeWorkspaceProfile(window.localStorage.getItem(storageKey)) }
  catch { return blank }
}

export async function makeWorkspaceAvatar(file: File) {
  if (!file.size || file.size > 12 * 1024 * 1024) throw Error('Choose an image under 12 MB.')
  if (!(file.type ? /^image\/(jpeg|png|webp|avif|gif|heic|heif)$/i.test(file.type)
    : /\.(jpe?g|png|webp|avif|gif|heic|heif)$/i.test(file.name))) {
    throw Error('Choose a JPG, PNG, WebP, GIF, AVIF or HEIC image.')
  }
  const image = new Image()
  const url = URL.createObjectURL(file)
  try {
    image.src = url
    await image.decode()
    const edge = Math.min(image.naturalWidth, image.naturalHeight)
    if (!edge || image.naturalWidth * image.naturalHeight > 62_000_000) throw Error('Image dimensions are too large.')
    const canvas = document.createElement('canvas')
    canvas.height = canvas.width = 192
    const context = canvas.getContext('2d')
    if (!context) throw Error('Image editing is unavailable.')
    context.fillStyle = '#eeeee9'
    context.fillRect(0, 0, 192, 192)
    context.drawImage(image, (image.naturalWidth - edge) / 2, (image.naturalHeight - edge) / 2, edge, edge, 0, 0, 192, 192)
    const result = canvas.toDataURL('image/jpeg', .86)
    if (result.length > 120_000 || !photoPattern.test(result)) throw Error('Image conversion is unavailable.')
    return result
  } catch {
    throw Error('This image couldn’t be opened. Try a JPG or PNG.')
  } finally {
    URL.revokeObjectURL(url)
  }
}
