// E3 - Order & Dispatch Management Engine (owner: Sahana C Gunjetti)
module.exports = {
  id: 'E3',
  name: 'Order & Dispatch Management Engine',
  description: 'Customer orders, priority queue, availability check, FEFO pick lists with stock reservation, packing, dispatch through E2, partial fulfilment, backorders, returns',
  routes: [['/api/orders', require('./routes')]],
};
