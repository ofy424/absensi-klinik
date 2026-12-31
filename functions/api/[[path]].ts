import { handlePagesRequest, type Env } from '../_shared/handler';

export const onRequest: PagesFunction<Env> = ({ request, env, params }) =>
  handlePagesRequest(request, env, params.path);
