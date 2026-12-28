// The boards on the site, in the order they show. What a board is comes from boards/*/*/board.json; here is only what a
// person who buys one needs. A new board gets a line when the release has its firmware.
export type Buy = { url: string; models: string };
export const BOARDS: { id: string; screen: "square" | "round"; buy: Buy }[] = [
  { id: "waveshare-154", screen: "square", buy: { url: "https://www.waveshare.com/esp32-s3-lcd-1.54.htm", models: "ESP32-S3-Touch-LCD-1.54" } },
  { id: "waveshare-amoled-175c", screen: "round", buy: { url: "https://www.waveshare.com/esp32-s3-touch-amoled-1.75c.htm", models: "ESP32-S3-Touch-AMOLED-1.75C" } },
];
