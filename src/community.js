// Community: ratings, comments and shared teams. Filled in once the hosted service is set up.
(() => {
  'use strict';
  const G = window.ERGuide;
  const { page } = G.helpers;
  G.register('community', {
    title: () => 'Community',
    render: () =>
      page(
        'Community',
        'Ratings, comments and teams shared by other players.',
        '<p class="notice">Community features need accounts and a hosted database, which are being set up. Until then, share teams with a link from the Team builder.</p>',
      ),
  });
})();
