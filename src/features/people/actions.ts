/** What can happen between the user and a person: each is a transfer, so none of it is income or expense (FR-11.3a). */
export type PersonAction = 'lend' | 'receive' | 'borrow' | 'payBack'

/** Whether the money goes to the person. */
export const GOES_OUT: Record<PersonAction, boolean> = { lend: true, receive: false, borrow: false, payBack: true }

/**
 * All of them, with the ones that fit what is owed first. With the eye closed the order is always the
 * same, because it would say who owes whom (FR-4.4).
 */
export function actionsFor(balance: number, hidden: boolean): PersonAction[] {
  if (hidden) return ['lend', 'receive', 'borrow', 'payBack']
  if (balance > 0) return ['receive', 'lend', 'borrow', 'payBack']
  return balance < 0 ? ['payBack', 'borrow', 'lend', 'receive'] : ['lend', 'borrow', 'receive', 'payBack']
}

/** "Ikhlaskan" needs something that is owed (FR-11.3b). With the eye closed it is always there, and its form says so when there is nothing. */
export const canLetOff = (balance: number, hidden: boolean): boolean => hidden || balance !== 0
