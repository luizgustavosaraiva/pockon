// The boards on the site, in the order they show. What a board is comes from boards/*/*/board.json; here is only what a
// person who buys one needs: its maker and model, the words to search for in a shop, and an
// AliExpress listing the owner chose (`shop`, its number). `pick_<screen>` in the texts says which option to take there. A new board gets a line when the release has its firmware.
export const BOARDS: { id: string; screen: "square" | "round"; maker: string; model: string; shop: string }[] = [
  { id: "waveshare-154", screen: "square", maker: "Waveshare", model: "ESP32-S3-Touch-LCD-1.54", shop: "1005011874532154" },
  { id: "waveshare-amoled-175c", screen: "round", maker: "Waveshare", model: "ESP32-S3-Touch-AMOLED-1.75C", shop: "1005013213693356" },
];
