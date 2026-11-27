const { PORTS, ORIGINS } = require('./lib/urls');

const apps = {
  creator: require('./apps/creator'),
  network: require('./apps/network'),
  shop: require('./apps/shop'),
};

for (const [name, app] of Object.entries(apps)) {
  app.listen(PORTS[name], () => {
    console.log(`${name.padEnd(8)} ${ORIGINS[name]}`);
  });
}
