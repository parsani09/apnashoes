export function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

export function effectivePrice(product) {
  return product.salePrice != null && product.salePrice < product.price
    ? product.salePrice
    : product.price;
}

export function slugify(value) {
  return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}
