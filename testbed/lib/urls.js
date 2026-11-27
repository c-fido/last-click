const PORTS = {
  creator: 3001,
  network: 3002,
  shop: 3003,
};

const ORIGINS = {
  creator: `http://creator.localhost:${PORTS.creator}`,
  network: `http://network.localhost:${PORTS.network}`,
  shop: `http://shop.localhost:${PORTS.shop}`,
};

function affiliateLink(affId, dest = `${ORIGINS.shop}/landing`) {
  const url = new URL('/click', ORIGINS.network);
  url.searchParams.set('aff', affId);
  url.searchParams.set('dest', dest);
  return url.toString();
}

module.exports = { PORTS, ORIGINS, affiliateLink };
