import { Cite, plugins } from '@citation-js/core'
import '@citation-js/plugin-bibtex'
import '@citation-js/plugin-csl'
import { check, FormError } from './model.js'

function paperLink(item, fields) {
  const doi = String(item.DOI || '').trim().replace(/^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)/i, '')
  if (/^10\.\d{4,9}\/\S+$/.test(doi)) return 'https://doi.org/' + doi
  const url = String(item.URL || '').trim()
  if (/^https?:\/\//i.test(url) && URL.canParse(url)) return url
  const id = String(fields.eprint || '').replace(/^arxiv:/i, '')
  if (/^arxiv$/i.test(fields.archiveprefix || fields.eprinttype || '') &&
      /^(?:\d{4}\.\d{4,5}|[a-z.-]+\/\d{7})(?:v\d+)?$/i.test(id)) return 'https://arxiv.org/abs/' + id
  check(!doi && !url,'DOI 또는 URL 형식을 확인해 주세요.')
  return ''
}

export function formatBibtex(source) {
  check(source && source.length<=50000,'BibTeX 한 건을 50,000자 이내로 붙여넣어 주세요.')
  try {
    const entries=plugins.input.data(source,'@bibtex/text')
    check(entries.length===1,'@article 또는 @inproceedings 등 BibTeX 항목을 한 건씩 붙여넣어 주세요.')
    const [item]=plugins.input.data(entries,'@biblatex/entries+list')
    const year=String(item.issued?.['date-parts']?.[0]?.[0] || '')
    check(/^\d{4}$/.test(year),'발행 연도(year 또는 date)를 확인해 주세요.')
    check(item.title?.trim() && item.author?.length,'논문 제목(title)과 저자(author)를 확인해 주세요.')
    const url=paperLink(item,entries[0].properties)
    // The site stores the link separately and groups publications by year.
    delete item.DOI
    delete item.URL
    delete item.accessed
    item.issued={'date-parts':[[Number(year)]]}
    const citation=new Cite([item]).format('bibliography',{format:'text',template:'apa',lang:'en-US'}).trim()
    check(citation && citation.length<=16000 && url.length<=1000,'서지 정보 또는 링크가 너무 깁니다.')
    return {year,citation,url}
  } catch (error) {
    if (error instanceof FormError) throw error
    throw new FormError('BibTeX 형식을 읽지 못했습니다. 중괄호와 쉼표를 확인해 주세요.')
  }
}
