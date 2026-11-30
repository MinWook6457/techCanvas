import type { APIRoute } from 'astro';
import { pngResponse, renderOgImage } from '../../lib/ogImage';
import { SITE_DESCRIPTION } from '../../lib/seo';

/** 글이 아닌 화면(홈, 카테고리, 목록)이 함께 쓰는 링크 미리보기 그림. /og/default.png */
export const GET: APIRoute = async () => {
  const png = await renderOgImage({ title: SITE_DESCRIPTION });
  return pngResponse(png);
};
