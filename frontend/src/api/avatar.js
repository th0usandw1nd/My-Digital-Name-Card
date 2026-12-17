const SIZE = 256

// 把使用者選的圖片從中間裁成正方形，縮小成 256×256 的 JPEG。
// 重新畫過的圖片不會帶著原始照片的拍攝地點等資訊。
export async function toAvatar(file) {
  let image
  try {
    image = await createImageBitmap(file)
  } catch {
    throw new Error('無法讀取這個檔案，請改用 JPG 或 PNG 圖片')
  }
  const side = Math.min(image.width, image.height)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIZE
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff' // JPEG 沒有透明，透明的地方補成白色
  ctx.fillRect(0, 0, SIZE, SIZE)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, SIZE, SIZE)
  image.close()
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('圖片處理失敗，請換一張試試'))), 'image/jpeg', 0.9)
  })
}
