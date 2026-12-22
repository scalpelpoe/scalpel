import { describe, expect, it } from 'vitest'
import { featureHealth } from './health'

describe('featureHealth', () => {
  it('records the failure message per feature', () => {
    featureHealth.getState().report('a', new Error('x'))
    featureHealth.getState().report('b', 'plain')
    expect(featureHealth.getState().failures).toMatchObject({ a: 'x', b: 'plain' })
  })

  it('clear forgets one feature and leaves the rest', () => {
    featureHealth.setState({ failures: {} })
    featureHealth.getState().report('a', 'x')
    featureHealth.getState().report('b', 'y')
    featureHealth.getState().clear('a')
    expect(featureHealth.getState().failures).toEqual({ b: 'y' })
    featureHealth.getState().clear('missing')
    expect(featureHealth.getState().failures).toEqual({ b: 'y' })
  })
})
