// src/utils/imageUtil.js
// スマホやPCから選択された画像ファイルを、送信前に軽量化（リサイズ）し、
// Cloud Functions へ送る Base64 文字列とプレビュー用 Data URL に変換するユーティリティです。

/**
 * Fileオブジェクトから Image 要素を読み込んで返す内部ヘルパー関数
 *
 * @param {File} file - ユーザーが選択または撮影した画像ファイル
 * @returns {Promise<HTMLImageElement>}
 */
function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      // 読み込みが終わったら一時URLを解放してメモリを節約します
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("画像ファイルを読み込めませんでした。JPEGまたはPNG形式を選択してください。"));
    };

    img.src = objectUrl;
  });
}

/**
 * 画像ファイルを指定した最大辺サイズに縮小し、JPEG の Base64 文字列へ変換します。
 *
 * @param {File} file - 元の画像ファイル
 * @param {number} maxEdge - 長辺の最大ピクセル数（デフォルト: 1280px）
 * @param {number} quality - JPEGの画質 0.0〜1.0（デフォルト: 0.75）
 * @returns {Promise<{
 *   imageBase64: string,
 *   mimeType: string,
 *   previewUrl: string,
 *   width: number,
 *   height: number
 * }>}
 */
export async function resizeImageToBase64(file, maxEdge = 1280, quality = 0.75) {
  // 画像以外のファイルが選ばれた場合はエラーにする
  if (!file || !file.type.startsWith("image/")) {
    throw new Error("画像ファイル（JPEG・PNGなど）を選択してください。");
  }

  const img = await loadImageFromFile(file);

  // 元の縦横サイズを取得
  let targetWidth = img.naturalWidth || img.width;
  let targetHeight = img.naturalHeight || img.height;

  // 長辺が maxEdge を超えている場合のみ、縦横比を保ったまま縮小する
  const longestEdge = Math.max(targetWidth, targetHeight);
  if (longestEdge > maxEdge) {
    const scale = maxEdge / longestEdge;
    targetWidth = Math.round(targetWidth * scale);
    targetHeight = Math.round(targetHeight * scale);
  }

  // 見えない Canvas（お絵かき領域）を作って縮小画像を描画する
  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("画像の縮小処理に必要なCanvasを初期化できませんでした。");
  }

  // PNGなどの透明背景が黒くならないよう、先に白で塗りつぶしておく
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, targetWidth, targetHeight);

  // リサイズサイズで画像を描画
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  // JPEG形式の Data URL（"data:image/jpeg;base64,xxxxx"）に変換
  const mimeType = "image/jpeg";
  const previewUrl = canvas.toDataURL(mimeType, quality);

  // 先頭の "data:image/jpeg;base64," を取り除いた純粋な Base64 部分を取り出す
  const commaIndex = previewUrl.indexOf(",");
  const imageBase64 = commaIndex >= 0 ? previewUrl.slice(commaIndex + 1) : previewUrl;

  return {
    imageBase64,
    mimeType,
    previewUrl,
    width: targetWidth,
    height: targetHeight,
  };
}