// The "colour hillshade" view: height bands and contour lines laid over a hillshade.
// Made in the browser from a picture's hillshade and heightmap.

// low to high, relative to each picture's own height range
const TINTS = [[60, 110, 70], [130, 160, 80], [215, 195, 110], [190, 130, 80], [150, 90, 80], [245, 245, 245]];

async function pixels(url) {
  const image = new Image();
  image.src = url;
  await image.decode();
  const c = document.createElement("canvas");
  const size = c.width = c.height = image.naturalWidth;
  const g = c.getContext("2d");
  g.drawImage(image, 0, 0);
  return [c, g, g.getImageData(0, 0, size, size)];
}

// A data URL of the coloured picture.
export async function colours(shadeUrl, heightUrl) {
  const [c, g, shade] = await pixels(shadeUrl);
  const [, , height] = await pixels(heightUrl);
  const h = height.data, out = shade.data, band = (i) => Math.floor(h[i] / 16), row = shade.width * 4;
  for (let i = 0; i < out.length; i += 4) {
    const t = h[i] / 255 * (TINTS.length - 1), low = Math.min(TINTS.length - 2, Math.floor(t)), mix = t - low;
    const edge = (i % row < row - 4 && band(i) !== band(i + 4)) || (i + row < out.length && band(i) !== band(i + row));
    const light = (0.25 + 0.95 * out[i] / 255) * (edge ? 0.55 : 1);
    for (let k = 0; k < 3; k++) out[i + k] = (TINTS[low][k] * (1 - mix) + TINTS[low + 1][k] * mix) * light;
  }
  g.putImageData(shade, 0, 0);
  return c.toDataURL();
}
