// 圖片與影片的共用工具：頭像、展品圖片、YouTube 影片。
import { api, apiUrl } from './client.js'

// 把圖片畫到畫布上再存成 JPEG。重新畫過的圖片不會帶著原始照片的拍攝地點等資訊。
async function redraw(file, getSize, quality = [0.9]) {
  let image
  try {
    image = await createImageBitmap(file)
  } catch {
    throw new Error('無法讀取這個檔案，請改用 JPG 或 PNG 圖片')
  }
  const { sx, sy, sw, sh, width, height } = getSize(image.width, image.height)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff' // JPEG 沒有透明，透明的地方補成白色
  ctx.fillRect(0, 0, width, height)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, sx, sy, sw, sh, 0, 0, width, height)
  image.close()
  for (const q of quality) {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', q))
    if (!blob) break
    if (blob.size <= MAX_BYTES || q === quality.at(-1)) return blob
  }
  throw new Error('圖片處理失敗，請換一張試試')
}

// ---- 頭像：從中間裁成正方形，縮小成 256×256 --------------------------------
const AVATAR_SIZE = 256

export function toAvatar(file) {
  return redraw(file, (w, h) => {
    const side = Math.min(w, h)
    return { sx: (w - side) / 2, sy: (h - side) / 2, sw: side, sh: side, width: AVATAR_SIZE, height: AVATAR_SIZE }
  })
}

// ---- 展品圖片：保留原本的比例，長邊最多 1600 像素 ---------------------------
const LONG_SIDE = 1600
const MAX_BYTES = 780_000 // 後端上限是 800 KB

export async function uploadExhibitImage(file) {
  const blob = await redraw(file, (w, h) => {
    const scale = Math.min(1, LONG_SIDE / Math.max(w, h))
    return { sx: 0, sy: 0, sw: w, sh: h, width: Math.round(w * scale), height: Math.round(h * scale) }
  }, [0.85, 0.75, 0.6, 0.45]) // 檔案太大時降低畫質再試
  const { id } = await api('/me/images', { method: 'POST', body: blob })
  return id
}

export const imageUrl = (id) => apiUrl(`/api/images/${id}`)

// ---- YouTube ---------------------------------------------------------------
// 從網址取出 11 碼的影片編號；不是 YouTube 影片網址時回傳空字串。後端也會再檢查一次。
const ID = /^[\w-]{11}$/

export function youtubeId(link) {
  const text = link.trim()
  if (ID.test(text)) return text
  let url
  try {
    url = new URL(text.includes('://') ? text : `https://${text}`)
  } catch {
    return ''
  }
  const host = url.hostname.replace(/^www\./, '')
  const parts = url.pathname.split('/').filter(Boolean)
  let id = ''
  if (host === 'youtu.be') id = parts[0]
  else if (['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com'].includes(host)) {
    if (url.pathname === '/watch') id = url.searchParams.get('v')
    else if (['shorts', 'embed', 'live', 'v'].includes(parts[0])) id = parts[1]
  }
  return ID.test(id ?? '') ? id : ''
}

// hqdefault 一定存在（480×360，16:9 的影片上下有黑邊）
export const youtubeThumb = (id) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
// youtube-nocookie 是 YouTube 的「隱私強化模式」，播放前不會在訪客的瀏覽器存 cookie
export const youtubeEmbed = (id) => `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`
