const publicPages = new Map([
  ['/team', '/team.html'],
  ['/learning/validators', '/learning/validators.html'],
  ['/learning/access', '/learning/access.html'],
  ['/666', '/666/index.html'],
]);

const redirects = new Map([...publicPages].map(([route, file]) => [file, route]));
redirects.set('/index.html', '/');
redirects.set('/learning/goals.html', '/learning');
redirects.set('/learning/goals', '/learning');

export function publicPageAliases(req, res, next) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const queryStart = req.url.indexOf('?');
  const pathname = queryStart < 0 ? req.url : req.url.slice(0, queryStart);
  const query = queryStart < 0 ? '' : req.url.slice(queryStart);
  const route = pathname.replace(/\/$/, '') || '/';
  const redirect = redirects.get(route);
  if (redirect) {
    res.writeHead(308, { Location: redirect + query });
    return res.end();
  }
  const filename = publicPages.get(route === '/learning' ? '/learning/validators' : route);
  if (filename) req.url = filename + query;
  next();
}
