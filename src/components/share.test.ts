import { afterEach, describe, expect, it, vi } from 'vitest'
import { canShareFile, shareFile } from './share'

const file = new File(['{}'], 'backup.json', { type: 'application/json' })
const browser = (over: object) => vi.stubGlobal('navigator', over)
afterEach(() => vi.unstubAllGlobals())

describe('canShareFile', () => {
  it('asks the browser about this very file', () => {
    const canShare = vi.fn(() => true)
    browser({ canShare })
    expect(canShareFile(file)).toBe(true)
    expect(canShare).toHaveBeenCalledWith({ files: [file] })
    browser({ canShare: () => false })
    expect(canShareFile(file)).toBe(false)
    browser({})
    expect(canShareFile(file)).toBe(false)
  })
})

describe('shareFile', () => {
  it('opens the share menu during the tap itself, with nothing but the file', () => {
    const share = vi.fn(() => new Promise(() => {}))
    browser({ share })
    void shareFile(file)
    expect(share.mock.calls).toEqual([[{ files: [file] }]])
  })

  it.each([
    ['shared', 'the file went to an app', () => Promise.resolve()],
    ['cancelled', 'the menu was closed', () => Promise.reject(new DOMException('Share canceled', 'AbortError'))],
    // Chrome only says no to a .json file here, after canShare said yes.
    ['refused', 'the browser does not share this file', () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError'))],
    ['refused', 'the browser cannot share files', () => Promise.reject(new TypeError('Invalid share data'))],
    [
      'refused',
      'there is no share menu',
      () => {
        throw new TypeError('navigator.share is not a function')
      },
    ],
  ])('says %s when %s', async (result, _case, share) => {
    browser({ share })
    expect(await shareFile(file)).toBe(result)
  })
})
