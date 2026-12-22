import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildYouTubeEmbedUrl,
  detectVideoLink,
  getDailymotionId,
  getDirectDownloadUrl,
  getEmbedCropScaleClass,
  getGoogleDriveFileId,
  getInstagramMedia,
  getStreamableId,
  getTikTokVideoId,
  getTwitchVideoId,
  getVimeoId,
  getWistiaId,
  getYouTubeId,
  inferMediaExtension,
  isEmbedOnlyUrl,
  isFacebookVideoUrl,
  supportsEmbedPostMessage,
} from './videoLinks.ts';

test('detects YouTube, Shorts, Vimeo, Dailymotion, Google Drive, and social media links', () => {
  assert.equal(getYouTubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(getYouTubeId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(getYouTubeId('https://www.youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(getVimeoId('https://vimeo.com/76979871'), '76979871');
  assert.equal(getDailymotionId('https://www.dailymotion.com/video/x8abcde'), 'x8abcde');
  assert.equal(getGoogleDriveFileId('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQr/view'), '1AbCdEfGhIjKlMnOpQr');
  assert.equal(getTikTokVideoId('https://www.tiktok.com/@creator/video/7234567890123456789'), '7234567890123456789');
  assert.deepEqual(getInstagramMedia('https://www.instagram.com/reel/CxYz12345/'), { kind: 'reel', id: 'CxYz12345' });
  assert.equal(isFacebookVideoUrl('https://www.facebook.com/watch/?v=1234567890'), true);
  assert.equal(isFacebookVideoUrl('https://fb.watch/abc123def/'), true);
  assert.equal(getStreamableId('https://streamable.com/abc123'), 'abc123');
  assert.equal(getWistiaId('https://fast.wistia.net/embed/iframe/avk9twrrbn'), 'avk9twrrbn');
  assert.equal(getTwitchVideoId('https://www.twitch.tv/videos/123456789'), '123456789');
});

test('detectVideoLink resolves branding-free autoplay-ready embed URLs and download helpers for all providers', () => {
  const yt = detectVideoLink('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(yt?.provider, 'youtube');
  assert.ok(yt?.embedUrl?.startsWith('https://www.youtube.com/embed/dQw4w9WgXcQ?'));
  assert.ok(buildYouTubeEmbedUrl('dQw4w9WgXcQ', true).startsWith('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?'));
  assert.ok(yt?.embedUrl?.includes('controls=0'));
  assert.ok(yt?.embedUrl?.includes('iv_load_policy=3'));
  assert.ok(yt?.embedUrl?.includes('modestbranding=1'));
  assert.ok(yt?.embedUrl?.includes('mute=1'));
  assert.equal(yt?.autoPosterUrl, 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
  assert.equal(getDirectDownloadUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(isEmbedOnlyUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), true);
  assert.equal(supportsEmbedPostMessage('youtube'), true);

  const vimeo = detectVideoLink('https://vimeo.com/76979871/abcdef12');
  assert.equal(vimeo?.provider, 'vimeo');
  assert.ok(vimeo?.embedUrl?.includes('title=0'));
  assert.ok(vimeo?.embedUrl?.includes('byline=0'));
  assert.ok(vimeo?.embedUrl?.includes('controls=0'));
  assert.ok(vimeo?.embedUrl?.includes('muted=1'));
  assert.ok(vimeo?.embedUrl?.includes('dnt=1'));
  assert.ok(vimeo?.embedUrl?.includes('h=abcdef12'));
  assert.equal(isEmbedOnlyUrl('https://vimeo.com/76979871'), true);
  assert.equal(supportsEmbedPostMessage('vimeo'), true);

  const dm = detectVideoLink('https://www.dailymotion.com/video/x8abcde');
  assert.equal(dm?.provider, 'dailymotion');
  assert.ok(dm?.embedUrl?.includes('ui-logo=0'));
  assert.ok(dm?.embedUrl?.includes('controls=0'));
  assert.ok(dm?.embedUrl?.includes('mute=1'));
  assert.ok(dm?.embedUrl?.includes('api=postMessage'));
  assert.equal(isEmbedOnlyUrl('https://www.dailymotion.com/video/x8abcde'), true);
  assert.equal(supportsEmbedPostMessage('dailymotion'), true);

  const gdrive = detectVideoLink('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQr/view');
  assert.equal(gdrive?.provider, 'gdrive');
  assert.ok(gdrive?.embedUrl?.includes('rm=minimal'));
  assert.equal(supportsEmbedPostMessage('gdrive'), false);
  assert.equal(isEmbedOnlyUrl('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQr/view'), false);
  assert.equal(
    getDirectDownloadUrl('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQr/view'),
    'https://drive.google.com/uc?export=download&id=1AbCdEfGhIjKlMnOpQr'
  );

  const tiktok = detectVideoLink('https://www.tiktok.com/@creator/video/7234567890123456789');
  assert.equal(tiktok?.provider, 'tiktok');
  assert.ok(tiktok?.embedUrl?.includes('controls=0'));
  assert.ok(tiktok?.embedUrl?.includes('muted=1'));
  assert.ok(tiktok?.embedUrl?.includes('music_info=0'));
  assert.equal(isEmbedOnlyUrl('https://www.tiktok.com/@creator/video/7234567890123456789'), true);
  assert.equal(supportsEmbedPostMessage('tiktok'), true);

  const ig = detectVideoLink('https://www.instagram.com/reel/CxYz12345/');
  assert.equal(ig?.provider, 'instagram');
  assert.equal(ig?.embedUrl, 'https://www.instagram.com/reel/CxYz12345/embed/');
  assert.equal(isEmbedOnlyUrl('https://www.instagram.com/reel/CxYz12345/'), true);
  assert.equal(supportsEmbedPostMessage('instagram'), false);

  const fb = detectVideoLink('https://www.facebook.com/watch/?v=1234567890');
  assert.equal(fb?.provider, 'facebook');
  assert.ok(fb?.embedUrl?.includes('show_text=false'));
  assert.ok(fb?.embedUrl?.includes('muted=true'));
  assert.ok(fb?.embedUrl?.includes('controls=false'));

  const streamable = detectVideoLink('https://streamable.com/abc123');
  assert.equal(streamable?.provider, 'streamable');
  assert.equal(streamable?.embedUrl, 'https://streamable.com/e/abc123?autoplay=1&muted=1&nocontrols=1');

  const wistia = detectVideoLink('https://company.wistia.com/medias/avk9twrrbn');
  assert.equal(wistia?.provider, 'wistia');
  assert.ok(wistia?.embedUrl?.includes('playbar=false'));
  assert.ok(wistia?.embedUrl?.includes('muted=true'));

  const twitch = detectVideoLink('https://www.twitch.tv/videos/123456789');
  assert.equal(twitch?.provider, 'twitch');
  assert.ok(twitch?.embedUrl?.includes('controls=false'));

  assert.equal(getEmbedCropScaleClass('youtube'), 'scale-[1.16]');
  assert.equal(getEmbedCropScaleClass('tiktok'), 'scale-[1.16]');
  assert.equal(getEmbedCropScaleClass('vimeo'), 'scale-[1.10]');
  assert.equal(getEmbedCropScaleClass('gdrive'), 'scale-[1.02]');

  assert.ok(
    getDirectDownloadUrl('https://www.dropbox.com/s/abc123/video.mp4?dl=0')?.includes('dl=1')
  );
  assert.equal(inferMediaExtension('https://cdn.example.com/movie.webm?token=1'), '.webm');

  const cloud = detectVideoLink('https://res.cloudinary.com/demo/video/upload/v1/dog.mp4');
  assert.equal(cloud?.provider, 'cloudinary');
  assert.ok(cloud?.autoPosterUrl?.includes('.jpg'));

  const dropbox = detectVideoLink('https://www.dropbox.com/s/abc123/video.mp4?dl=0');
  assert.equal(dropbox?.provider, 'dropbox');
  assert.ok(dropbox?.normalizedUrl.includes('raw=1'));

  const direct = detectVideoLink('https://archive.org/download/sample/clip.mp4');
  assert.equal(direct?.provider, 'direct');

  const external = detectVideoLink('https://example.org/watch/movie-stream');
  assert.equal(external?.provider, 'external');
});
