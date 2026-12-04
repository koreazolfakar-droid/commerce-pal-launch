import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
const java = name => readFileSync(new URL(`../android/app/src/main/java/store/spacecallapp/app/${name}.java`, import.meta.url), 'utf8');

test('Shop retains and clears collection selection and scopes the paginated catalog through actual membership', () => {
  const activity = java('NativeStoreActivity');
  assert.match(activity, /getStringArrayList\("shopCollectionIds"\)/);
  assert.match(activity, /putStringArrayList\("shopCollectionIds"/);
  assert.match(activity, /shopCollectionIds\.clear\(\);[\s\S]*shopCollectionIds\.addAll\(chosenCollections\)/);
  assert.match(activity, /ShopCollectionFacets\.effective\(shopCollectionIds, cmsCollection\)/);
  const catalog = java('NativeCatalog');
  assert.match(catalog, /ShopCollectionFacets\.filter\(collectionIds\)/);
  assert.match(catalog, /appendQueryParameter\("membership\.collection_id", collectionFilter\)/);
  assert.match(java('ShopFacetControl'), /ar \? "المجموعات" : "Collections"/);
});
