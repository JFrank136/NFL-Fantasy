import { describe, expect, it } from 'vitest'
import { initialLastName, lastNameOnly } from './nameDisplay'

describe('initialLastName', () => {
  it('shortens a two-word name', () => {
    expect(initialLastName('Christian McCaffrey')).toBe('C. McCaffrey')
  })

  it('keeps the rest of a multi-word name', () => {
    expect(initialLastName('Jacksonville Jaguars')).toBe('J. Jaguars')
  })

  it('passes through a single-word name unchanged', () => {
    expect(initialLastName('Cardinals')).toBe('Cardinals')
  })
})

describe('lastNameOnly', () => {
  it('returns the last word of a two-word name', () => {
    expect(lastNameOnly('Christian McCaffrey')).toBe('McCaffrey')
  })

  it('passes through a single-word name unchanged', () => {
    expect(lastNameOnly('Cardinals')).toBe('Cardinals')
  })
})
