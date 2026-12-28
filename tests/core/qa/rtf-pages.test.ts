import { expect, it } from 'vitest'
import { serializeRtf } from '@core/formats/rtf'
import { newDocument } from '@core/model'
import { sampleScript } from '@core/sample'

it('starts the script at page 1 after a title page, with exact line spacing', () => {
  const rtf = serializeRtf(sampleScript())
  expect(rtf.match(/\\sect\\sectd\\pgnrestart\\pgnstarts1\\titlepg/g)).toHaveLength(1)
  expect(rtf.indexOf('TARE WEIGHT')).toBeLessThan(rtf.indexOf('\\sectd'))
  expect(rtf).not.toContain('\\slmult1')
  const plain = newDocument()
  expect(serializeRtf({ ...plain, titlePage: { ...plain.titlePage, title: '' } })).toBeTypeOf('string')
})
