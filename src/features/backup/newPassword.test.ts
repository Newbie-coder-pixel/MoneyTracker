import { beforeEach, expect, it } from 'vitest'
import { changePassword, forgetPassword, newPassword } from './newPassword'

beforeEach(forgetPassword)

it('is a generated one at first, the same until its file has left the phone or another one is asked for', () => {
  const first = newPassword()
  expect(first).toEqual({ generated: expect.stringMatching(/^([a-z]{4}-){5}[a-z]{4}$/), typed: null })
  expect(newPassword()).toEqual(first)
  const second = changePassword({ generated: 'another one' })
  expect(second).toEqual({ generated: 'another one', typed: null })
  expect(newPassword()).toEqual(second)
  forgetPassword()
  expect([first.generated, second.generated]).not.toContain(newPassword().generated)
})

it('keeps a typed one the same way, until its file has left the phone', () => {
  const { generated } = newPassword()
  for (const typed of ['', 'k', "kucing it's--ok"]) expect(changePassword({ typed })).toEqual({ generated, typed })
  expect(newPassword()).toEqual({ generated, typed: "kucing it's--ok" })
  forgetPassword()
  expect(newPassword().typed).toBeNull()
})

it('goes back to the same generated one, which may be saved already, after typing or an empty field', () => {
  const { generated } = newPassword()
  changePassword({ typed: 'kucing oren' })
  expect(changePassword({ typed: null })).toEqual({ generated, typed: null })
  changePassword({ typed: '' })
  expect(newPassword()).toEqual({ generated, typed: null })
})
