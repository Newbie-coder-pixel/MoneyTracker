import { expect, it } from 'vitest'
import { anotherPassword, forgetPassword, generatedPassword } from './generatedPassword'

it('stays the same until its file has left the phone or another one is asked for', () => {
  const first = generatedPassword()
  expect(generatedPassword()).toBe(first)
  const second = anotherPassword()
  expect(second).not.toBe(first)
  expect(generatedPassword()).toBe(second)
  forgetPassword()
  expect([first, second]).not.toContain(generatedPassword())
})
