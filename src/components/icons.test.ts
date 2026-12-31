import { Coffee, Ellipsis } from 'lucide-react'
import { describe, expect, it } from 'vitest'
import { iconFor } from './icons'

describe('iconFor', () => {
  it('has an icon for every name, also for one that every object has', () => {
    expect(iconFor('coffee')).toBe(Coffee)
    for (const name of ['', 'gone', 'constructor', '__proto__', 'toString', 'hasOwnProperty']) expect(iconFor(name), name).toBe(Ellipsis)
  })
})
