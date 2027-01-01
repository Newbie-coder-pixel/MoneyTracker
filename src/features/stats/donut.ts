type Box = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>

/**
 * Which slice of the donut a tap is on, or -1. The slices go clockwise from the top. The ring is narrower
 * than a finger, so a tap a little next to it counts as well.
 */
export function sliceAt(tap: { clientX: number; clientY: number }, box: Box, amounts: number[]): number {
  const x = tap.clientX - box.left - box.width / 2
  const y = tap.clientY - box.top - box.height / 2
  const distance = Math.hypot(x, y) / (Math.min(box.width, box.height) / 2)
  if (distance < 0.6 || distance > 1.1) return -1
  const round = (Math.atan2(x, -y) / (2 * Math.PI) + 1) % 1
  let rest = round * amounts.reduce((sum, amount) => sum + amount, 0)
  return amounts.findIndex((amount) => (rest -= amount) < 0)
}
