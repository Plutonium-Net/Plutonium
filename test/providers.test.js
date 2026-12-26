import test from 'node:test'
import assert from 'node:assert/strict'
import { mapMedia } from '../src/providers/anilist.js'
import { mapManga as mapAniSearch } from '../src/providers/anisearch.js'
import { browseAll, searchAll } from '../src/providers/index.js'
import { mapManga as mapJikan } from '../src/providers/jikan.js'
import { mapChapter, mapManga as mapMangaDex, pickDescription, pickTitle } from '../src/providers/mangadex.js'

test('MangaDex title picker prefers English, then romaji, then alt titles', () => {
  assert.equal(pickTitle({ 'ja-ro': 'Sousou no Frieren' }, []), 'Sousou no Frieren')
  assert.equal(pickTitle({ ja: '葬送のフリーレン' }, [{ en: 'Frieren: Beyond Journey’s End' }]), 'Frieren: Beyond Journey’s End')
  assert.equal(pickTitle({ en: 'English title', 'ja-ro': 'Romaji' }, []), 'English title')
  assert.equal(pickTitle({}, []), 'Untitled')
})

test('MangaDex description picker prefers English then any language', () => {
  assert.equal(pickDescription({ ja: '日本語', en: 'English text' }), 'English text')
  assert.equal(pickDescription({ ja: '日本語' }), '日本語')
  assert.equal(pickDescription({}), null)
})

test('MangaDex manga maps relationships into cover and authors', () => {
  const manga = mapMangaDex({
    id: '64a93898-3c15-4285-b304-3f23a6d825c6',
    attributes: {
      title: { 'ja-ro': 'Sousou no Frieren' },
      altTitles: [{ en: 'Frieren: Beyond Journey’s End' }],
      description: { en: 'A mage walks north.' },
      status: 'ongoing',
      year: 2020,
      lastChapter: '140',
      lastVolume: '14',
      originalLanguage: 'ja',
      tags: [
        { attributes: { name: { en: 'Adventure' } } },
        { attributes: { name: { en: 'Drama' } } },
      ],
    },
    relationships: [
      { type: 'author', attributes: { name: 'Yamada Kanehito' } },
      { type: 'artist', attributes: { name: 'Abe Tsukasa' } },
      { type: 'cover_art', attributes: { fileName: 'cover.jpg' } },
    ],
  })
  assert.equal(manga.id, '64a93898-3c15-4285-b304-3f23a6d825c6')
  assert.equal(manga.source, 'mangadex')
  assert.equal(manga.title, 'Frieren: Beyond Journey’s End')
  assert.ok(manga.altTitles.includes('Sousou no Frieren'))
  assert.ok(manga.altTitles.includes('Frieren: Beyond Journey’s End'))
  assert.equal(manga.description, 'A mage walks north.')
  assert.equal(manga.cover, 'https://uploads.mangadex.org/covers/64a93898-3c15-4285-b304-3f23a6d825c6/cover.jpg.512.jpg')
  assert.equal(manga.status, 'ongoing')
  assert.equal(manga.year, 2020)
  assert.equal(manga.chapters, 140)
  assert.equal(manga.volumes, 14)
  assert.deepEqual(manga.genres, ['Adventure', 'Drama'])
  assert.deepEqual(manga.authors, ['Yamada Kanehito', 'Abe Tsukasa'])
  assert.equal(manga.url, 'https://mangadex.org/title/64a93898-3c15-4285-b304-3f23a6d825c6')
  assert.equal(manga.rating, null)
})

test('MangaDex content rating is carried as rating', () => {
  const manga = mapMangaDex({ id: 'x', attributes: { title: { en: 'Test' }, contentRating: 'suggestive' }, relationships: [] })
  assert.equal(manga.rating, 'suggestive')
})

test('MangaDex chapter maps the scanlation group and page count', () => {
  const chapter = mapChapter({
    id: 'a9d56469-b8d7-4bc5-8203-44c289b1c53a',
    attributes: {
      volume: null,
      chapter: '1',
      title: 'A Peaceful Lifestyle',
      translatedLanguage: 'en',
      pages: 26,
      publishAt: '2026-12-01T21:40:42+00:00',
      externalUrl: null,
    },
    relationships: [
      { type: 'scanlation_group', attributes: { name: 'Kirei Cake' } },
      { type: 'manga' },
    ],
  })
  assert.equal(chapter.id, 'a9d56469-b8d7-4bc5-8203-44c289b1c53a')
  assert.equal(chapter.chapter, '1')
  assert.equal(chapter.volume, null)
  assert.equal(chapter.title, 'A Peaceful Lifestyle')
  assert.equal(chapter.language, 'en')
  assert.equal(chapter.pages, 26)
  assert.equal(chapter.group, 'Kirei Cake')
})

test('AniList media maps into the shared shape', () => {
  const manga = mapMedia({
    id: 118586,
    idMal: 126285,
    title: { romaji: 'Sousou no Frieren', english: "Frieren: Beyond Journey’s End", native: '葬送のフリーレン' },
    description: 'A mage walks north.',
    coverImage: { large: 'https://s4.anilist.co/file/cover.jpg' },
    bannerImage: 'https://s4.anilist.co/file/banner.jpg',
    genres: ['Adventure', 'Drama'],
    chapters: null,
    volumes: null,
    status: 'RELEASING',
    startDate: { year: 2020, month: 4, day: 28 },
    siteUrl: 'https://anilist.co/manga/118586',
    averageScore: 91,
    format: 'MANGA',
  })
  assert.equal(manga.id, '118586')
  assert.equal(manga.source, 'anilist')
  assert.equal(manga.title, "Frieren: Beyond Journey’s End")
  assert.equal(manga.status, 'ongoing')
  assert.equal(manga.year, 2020)
  assert.equal(manga.chapters, null)
  assert.equal(manga.cover, 'https://s4.anilist.co/file/cover.jpg')
  assert.equal(manga.score, 91)
  assert.equal(manga.malId, 126285)
  assert.equal(manga.rating, 'safe')
})

test('Jikan manga maps into the shared shape', () => {
  const manga = mapJikan({
    mal_id: 13,
    title: 'One Piece',
    title_english: 'One Piece',
    title_japanese: 'ワンピース',
    synopsis: 'Pirates.',
    images: { jpg: { large_image_url: 'https://cdn.myanimelist.net/images/manga/1.jpg' } },
    chapters: 1174,
    volumes: 110,
    status: 'Publishing',
    published: { prop: { from: { year: 1997 } } },
    score: 9.22,
    url: 'https://myanimelist.net/manga/13',
    genres: [{ name: 'Action' }],
    themes: [{ name: 'Pirates' }],
    authors: [{ name: 'Oda, Eiichiro' }],
    type: 'Manga',
  })
  assert.equal(manga.id, '13')
  assert.equal(manga.source, 'jikan')
  assert.equal(manga.title, 'One Piece')
  assert.equal(manga.status, 'ongoing')
  assert.equal(manga.year, 1997)
  assert.equal(manga.chapters, 1174)
  assert.equal(manga.score, 92.2)
  assert.deepEqual(manga.genres, ['Action', 'Pirates'])
  assert.deepEqual(manga.authors, ['Oda, Eiichiro'])
  assert.equal(manga.malId, 13)
  assert.equal(manga.rating, null)
})

test('aniSearch manga maps into the shared shape and strips HTML from synopsis', () => {
  const manga = mapAniSearch({
    id: 724,
    url: 'https://www.anisearch.com/manga/724,one-piece',
    external_ids: { myanimelist: 13 },
    title: 'One Piece',
    title_native: 'ワンピース',
    status: 'Ongoing',
    year: 1997,
    type: 'Manga',
    chapters: 1166,
    volumes: 114,
    mangaka: [{ id: 1, name: 'Eiichirou ODA' }],
    genres: { main: ['Adventure'], subsidiary: ['Comedy'], tags: ['Pirates'] },
    cover: { available: true, medium: 'https://www.anisearch.com/cover-m.jpg', large: 'https://www.anisearch.com/cover-l.jpg' },
    score: 86,
    synonyms: ['OP'],
    synopsis: { text: 'Wealth, <b>power</b> and fame.', source: 'anisearch' },
  })
  assert.equal(manga.id, '724')
  assert.equal(manga.source, 'anisearch')
  assert.equal(manga.title, 'One Piece')
  assert.deepEqual(manga.altTitles, ['ワンピース', 'OP'])
  assert.equal(manga.description, 'Wealth, power and fame.')
  assert.equal(manga.cover, 'https://www.anisearch.com/cover-l.jpg')
  assert.equal(manga.status, 'ongoing')
  assert.equal(manga.score, 86)
  assert.equal(manga.malId, 13)
  assert.deepEqual(manga.genres, ['Adventure', 'Comedy'])
  assert.deepEqual(manga.authors, ['Eiichirou ODA'])
  assert.equal(manga.attribution, 'Data from aniSearch.')
})

test('searchAll rejects unknown sources and non-numeric aniSearch queries without network calls', async () => {
  await assert.rejects(searchAll('frieren', { source: 'nope' }), (error) => error.status === 400)
  await assert.rejects(searchAll('frieren', { source: 'anisearch' }), /numeric aniSearch ID/)
  await assert.rejects(searchAll('   '), /Missing q/)
})

test('browseAll rejects unknown sources before any network call', async () => {
  await assert.rejects(browseAll({ source: 'nope' }), (error) => error.status === 400)
  await assert.rejects(browseAll({ source: 'anisearch' }), (error) => error.status === 400)
})
