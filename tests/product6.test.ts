import { describe, expect, it } from 'vitest'
import { navigation, navItemForPath } from '@/app/navigation'
import { ClickSequencer } from '@/interaction/clickSequencer'
import { defaultBrush } from '@/whiteboard/defaults'
import { defaultHandMouse, defaultPen } from '@/settings/settingsStore'

describe('6.0 product defaults', () => {
  it('ships blue as the default ink', () => {
    expect(defaultBrush.color).toBe('#3f6df0')
  })

  it('puts the whiteboard at the root and Home under other features', () => {
    expect(navigation[0]?.items[0]?.to).toBe('/')
    expect(navigation[0]?.items[0]?.labelKey).toBe('nav.whiteboard')
    const other = navigation.find((group) => group.labelKey === 'nav.otherGroup')
    expect(other?.items.some((item) => item.to === '/home')).toBe(true)
    expect(navItemForPath('/')?.to).toBe('/')
  })

  it('keeps every earlier route reachable', () => {
    const paths = navigation.flatMap((group) => group.items.map((item) => item.to))
    for (const path of [
      '/sign-reader',
      '/dictionary',
      '/gestures',
      '/camera',
      '/gallery',
      '/training',
      '/calibration',
      '/settings',
    ]) {
      expect(paths).toContain(path)
    }
  })

  it('enables the pen and leaves the hand mouse opt-in', () => {
    expect(defaultPen.enabled).toBe(true)
    expect(defaultHandMouse.enabled).toBe(false)
  })

  it('accepts a new double-click window from settings', () => {
    const sequencer = new ClickSequencer()
    sequencer.setStrokeWindow(400)
    const events = []
    sequencer.step({ indexDown: false, middleDown: false }, 0)
    sequencer.step({ indexDown: false, middleDown: false }, 100)
    sequencer.step({ indexDown: true, middleDown: false }, 120)
    events.push(...sequencer.step({ indexDown: true, middleDown: false }, 180))
    sequencer.step({ indexDown: false, middleDown: false }, 220)
    sequencer.step({ indexDown: true, middleDown: false }, 260)
    // 260 is now inside the 400 ms window, so this is a double click. The
    // first press was already reported immediately; the double upgrades it.
    events.push(...sequencer.step({ indexDown: true, middleDown: false }, 320))
    expect(events).toEqual([
      { button: 'left', count: 1, at: 180 },
      { button: 'left', count: 2, at: 320 },
    ])
  })
})
