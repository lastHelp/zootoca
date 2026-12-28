import { Figure } from "./figure.js";

// Pointy-top hexagon (vertices at 90°/270°). Only implements Figure's
// abstract methods - everything else is inherited.
export class Hexagon extends Figure {
  drawShape(graphics) {
    for (let side = 0; side < 6; side += 1) {
      const angle = Math.PI / 6 + (side * Math.PI) / 3;
      const pointX = Math.cos(angle) * this.radius;
      const pointY = Math.sin(angle) * this.radius;
      if (side === 0) graphics.moveTo(pointX, pointY);
      else graphics.lineTo(pointX, pointY);
    }
    graphics.closePath();
  }

  getNeighborDistance() {
    return this.radius * Math.sqrt(3);
  }

  // Side k runs from vertex k to vertex k + 1 (the same vertices as
  // drawShape), and the neighbor across it sits straight out from its
  // midpoint, at 60 + 60k degrees.
  getEdges() {
    const distance = this.getNeighborDistance();
    const edges = [];
    for (let side = 0; side < 6; side += 1) {
      const from = Math.PI / 6 + (side * Math.PI) / 3;
      const to = from + Math.PI / 3;
      const out = from + Math.PI / 6;
      edges.push({
        fromX: Math.cos(from) * this.radius,
        fromY: Math.sin(from) * this.radius,
        toX: Math.cos(to) * this.radius,
        toY: Math.sin(to) * this.radius,
        neighborX: Math.cos(out) * distance,
        neighborY: Math.sin(out) * distance,
      });
    }
    return edges;
  }

  // Rows overlap by a quarter of the height, and every odd row is shifted
  // half a column so its hexagons sit in the gaps of the row above.
  // From the exact geometry rather than the drawn bounds, which also
  // include the grid-line stroke (see Figure.draw) and would push
  // tiles apart by its width.
  getGridLayout() {
    const width = this.radius * Math.sqrt(3);
    const height = this.radius * 2;
    return {
      colSpacing: width,
      rowSpacing: height * 0.75,
      oddRowOffsetX: width * 0.5,
    };
  }
}
