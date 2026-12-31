/**
 * For the `ref` of something that has just appeared and has to be seen: the page scrolls as little
 * as it takes, or not at all. Its class `scroll-mt-[…]` keeps it clear of the header.
 */
export const bringIntoView = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest' })
