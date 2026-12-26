// Source artwork uses 100 design units per inter-eye distance.
// The bottom of the SVG sits "offset" distances above the eye midpoint.
export const LOOKS = [
  { id: "bunny", name: "Bunny ears", src: "/looks/bunny.svg", width: 3, height: 2.34, offset: 0.35 },
  { id: "cat", name: "Cat ears", src: "/looks/cat.svg", width: 3, height: 1.91, offset: 0.35 },
  { id: "bear", name: "Bear ears", src: "/looks/bear.svg", width: 3, height: 1.7, offset: 0.35 },
  { id: "berry", name: "Berry hat", src: "/looks/berry.svg", width: 3.2, height: 1.53, offset: 0.45 },
  { id: "bow", name: "Pink bow", src: "/looks/bow.svg", width: 3, height: 1.92, offset: 0.35 },
  { id: "tiara", name: "Tiara", src: "/looks/tiara.svg", width: 2.8, height: 1.42, offset: 0.61 },
  { id: "cap", name: "Star cap", src: "/looks/cap.svg", width: 3.1, height: 1.36, offset: 0.45 },
  { id: "daisy", name: "Daisies", src: "/looks/daisy.svg", width: 3.2, height: 1.25, offset: 0.43 },
] as const;
