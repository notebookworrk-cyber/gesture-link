import type { LucideIcon } from 'lucide-react'
import {
  BookOpen,
  Camera,
  Crosshair,
  GraduationCap,
  Hand,
  House,
  Image,
  PenLine,
  Settings,
  Sparkles,
  ScanLine,
} from 'lucide-react'
import type { MessageKey } from '@/localization/locales/en'

export interface NavItem {
  to: string
  labelKey: MessageKey
  icon: LucideIcon
  /** Key for the breadcrumb / workspace heading. */
  titleKey: MessageKey
}

export interface NavGroup {
  labelKey: MessageKey
  items: NavItem[]
}

/**
 * The whiteboard is the product, so it owns `/`. Everything inherited from
 * earlier builds is still reachable under "Other features" rather than being
 * removed or hidden behind a developer menu.
 */
export const navigation: NavGroup[] = [
  {
    labelKey: 'nav.workspaceGroup',
    items: [
      { to: '/', labelKey: 'nav.whiteboard', titleKey: 'page.whiteboard.title', icon: PenLine },
      {
        to: '/sign-reader',
        labelKey: 'nav.signReader',
        titleKey: 'page.signReader.title',
        icon: Hand,
      },
      {
        to: '/dictionary',
        labelKey: 'nav.dictionary',
        titleKey: 'page.dictionary.title',
        icon: BookOpen,
      },
      {
        to: '/gestures',
        labelKey: 'nav.gestures',
        titleKey: 'page.gestures.title',
        icon: Sparkles,
      },
    ],
  },
  {
    labelKey: 'nav.otherGroup',
    items: [
      { to: '/home', labelKey: 'nav.home', titleKey: 'nav.home', icon: House },
      { to: '/camera', labelKey: 'nav.camera', titleKey: 'page.camera.title', icon: Camera },
      { to: '/gallery', labelKey: 'nav.gallery', titleKey: 'page.gallery.title', icon: Image },
      {
        to: '/training',
        labelKey: 'nav.training',
        titleKey: 'page.training.title',
        icon: GraduationCap,
      },
      {
        to: '/calibration',
        labelKey: 'nav.calibration',
        titleKey: 'page.calibration.title',
        icon: Crosshair,
      },
      {
        to: '/tracking-debug',
        labelKey: 'debug.title',
        titleKey: 'debug.title',
        icon: ScanLine,
      },
    ],
  },
  {
    labelKey: 'nav.systemGroup',
    items: [
      {
        to: '/settings',
        labelKey: 'nav.settings',
        titleKey: 'settings.title',
        icon: Settings,
      },
    ],
  },
]

export const allNavItems: NavItem[] = navigation.flatMap((group) => group.items)

export function navItemForPath(pathname: string): NavItem | undefined {
  if (pathname === '/') return allNavItems[0]
  return allNavItems.find((item) => item.to !== '/' && pathname.startsWith(item.to))
}
