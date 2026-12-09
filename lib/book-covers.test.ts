import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOpenLibraryCoverUrl,
  cleanBookTitle,
  extractPrimaryAuthorSurname,
  isAllowedCoverUrl,
  pickCoverIdFromOpenLibraryDocs,
} from './book-covers';

test('cleanBookTitle removes accents and parenthetical metadata cleanly', () => {
  assert.equal(
    cleanBookTitle('Causal Inference: What If (Edición abierta Harvard HSPH)'),
    'Causal Inference: What If'
  );
  assert.equal(
    cleanBookTitle('Diseño Estadístico [2ª Ed.]'),
    'Diseno Estadistico'
  );
});

test('extractPrimaryAuthorSurname extracts first author surname accurately', () => {
  assert.equal(extractPrimaryAuthorSurname('Kohavi, Tang & Xu (2020)'), 'Kohavi');
  assert.equal(extractPrimaryAuthorSurname('Hernán & Robins (2024)'), 'Hernan');
  assert.equal(extractPrimaryAuthorSurname('Miguel Hernán (2024)'), 'Hernan');
  assert.equal(extractPrimaryAuthorSurname('Fabijan et al. (2019)'), 'Fabijan');
});

test('isAllowedCoverUrl strictly allows only HTTPS Open Library cover paths', () => {
  assert.equal(isAllowedCoverUrl('https://covers.openlibrary.org/b/id/15265018-M.jpg'), true);
  assert.equal(isAllowedCoverUrl('https://covers.openlibrary.org/b/isbn/9781108601375-L.jpg'), true);
  assert.equal(isAllowedCoverUrl('http://covers.openlibrary.org/b/id/15265018-M.jpg'), false);
  assert.equal(isAllowedCoverUrl('javascript:alert(1)'), false);
  assert.equal(isAllowedCoverUrl('https://127.0.0.1/b/id/15265018-M.jpg'), false);
  assert.equal(isAllowedCoverUrl('https://evil.example.com/cover.jpg'), false);
  assert.equal(isAllowedCoverUrl(undefined), false);
});

test('pickCoverIdFromOpenLibraryDocs prefers matching author surname and ignores missing covers', () => {
  const docs = [
    { title: 'Unrelated Book', author_name: ['John Doe'], cover_i: 111 },
    { title: 'Causal Inference', author_name: ['Miquel A. Hernan'], cover_i: 13705262 },
  ];
  assert.equal(pickCoverIdFromOpenLibraryDocs(docs, 'Hernan'), 13705262);
  assert.equal(buildOpenLibraryCoverUrl(13705262), 'https://covers.openlibrary.org/b/id/13705262-M.jpg');
});
