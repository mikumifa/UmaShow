import assetUrl from './assetUrl';

describe('assetUrl', () => {
  afterEach(() => {
    delete document.documentElement.dataset.autouma;
    delete document.documentElement.dataset.umashow;
  });

  test('strips leading ./ and / when building asset:// URLs on desktop', () => {
    expect(assetUrl('./icons/story/utx_ico_storyprogress_01.png')).toBe(
      'asset:///icons/story/utx_ico_storyprogress_01.png',
    );
    expect(assetUrl('/icons/story/utx_ico_storyprogress_00.png')).toBe(
      'asset:///icons/story/utx_ico_storyprogress_00.png',
    );
  });

  test('resolves relative URLs against document.baseURI in web/mobile mode', () => {
    document.documentElement.dataset.umashow = 'true';
    expect(assetUrl('./icons/story/utx_ico_storyprogress_01.png')).toBe(
      new URL(
        'icons/story/utx_ico_storyprogress_01.png',
        document.baseURI,
      ).toString(),
    );
  });
});
