import { describe, expect, it } from 'vitest'
import { sliceAt } from './donut'

describe('sliceAt', () => {
  // As on the screen: wider than high, and not at the top left.
  const box = { left: 32, top: 300, width: 256, height: 224 }
  /** So far from the middle, in parts of the radius, and so far round, clockwise from the top. */
  const tap = (distance: number, part: number, amounts: number[]) =>
    sliceAt(
      {
        clientX: 32 + 128 + 112 * distance * Math.sin(part * 2 * Math.PI),
        clientY: 300 + 112 - 112 * distance * Math.cos(part * 2 * Math.PI),
      },
      box,
      amounts,
    )

  it('goes clockwise from the top', () => {
    const amounts = [40, 30, 20, 10]
    expect([0.01, 0.39, 0.41, 0.69, 0.71, 0.89, 0.91, 0.99].map((part) => tap(0.85, part, amounts))).toEqual([0, 0, 1, 1, 2, 2, 3, 3])
  })

  it('is the only slice wherever it is tapped', () => {
    expect([0, 0.25, 0.5, 0.75].map((part) => tap(0.85, part, [7]))).toEqual([0, 0, 0, 0])
  })

  it('takes a finger that is a little next to the ring, but not one in its middle or in a corner', () => {
    expect([0.62, 1.05].map((distance) => tap(distance, 0.2, [1]))).toEqual([0, 0])
    expect([0, 0.5, 1.2].map((distance) => tap(distance, 0.2, [1]))).toEqual([-1, -1, -1])
  })
})
