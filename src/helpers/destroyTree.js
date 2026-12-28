// Destroys `node` and everything in it, the drawings' geometry included.
//
// Pixi's own destroy({ children: true }) leaves every Graphics' context
// behind - options given, it only destroys one when told `context: true` -
// and the renderer holds on to those, geometry and all, until its idle
// clean-up gets to them. `context: true` would take shared contexts down too
// (see Figure, FoodMarkers); destroy() with no options takes only the
// context a Graphics owns, so that's what each node gets.
export function destroyTree(node) {
  const nodes = [];
  const collect = (each) => {
    nodes.push(each);
    each.children?.forEach(collect);
  };
  collect(node);
  nodes.forEach((each) => {
    if (!each.destroyed) each.destroy();
  });
}
