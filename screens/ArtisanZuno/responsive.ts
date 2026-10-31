import { PixelRatio, useWindowDimensions } from "react-native";

const BASE_WIDTH = 390;

export function useScale() {
  const { width } = useWindowDimensions();
  const ratio = Math.min(Math.max(width / BASE_WIDTH, 0.85), 1.3);
  return (size: number) => Math.round(PixelRatio.roundToNearestPixel(size * ratio));
}