// Fotos de fondo: se guardan solo en este celular (reducidas) y rotan cada vez que se abre la app.
const KEY = 'fondo-v1'
export interface BgSettings { photos: string[]; veil: number }
export const MAX_PHOTOS = 5

export function loadBg(): BgSettings {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? ''); if (Array.isArray(v.photos)) return { photos: v.photos.filter((p: unknown) => typeof p === 'string' && p.startsWith('data:image/')), veil: Number(v.veil) || 0.55 } } catch { /* sin fondo */ }
  return { photos: [], veil: 0.55 }
}
export function saveBg(s: BgSettings) {
  try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { throw new Error('No hay espacio para más fotos en este celular. Quita alguna.') }
  window.dispatchEvent(new Event('fondo-cambio'))
}

/** Reduce la foto (máx. 1280 px, JPEG) para que ocupe poco. */
export async function shrinkPhoto(f: File): Promise<string> {
  if (!f.type.startsWith('image/')) throw new Error('Elige una imagen (JPG o PNG)')
  const bmp = await createImageBitmap(f)
  const k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k)
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height); bmp.close()
  return c.toDataURL('image/jpeg', 0.72)
}
