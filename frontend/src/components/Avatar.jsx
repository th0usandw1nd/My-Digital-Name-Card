// 圓形頭像；沒有上傳圖片時，顯示姓名的第一個字。
export default function Avatar({ src, name }) {
  return <div className="avatar">{src ? <img src={src} alt={`${name}的頭像`} /> : name.slice(0, 1)}</div>
}
