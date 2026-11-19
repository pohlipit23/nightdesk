import { RouterProvider } from "react-router";
import { createRouter } from "./routes";

const router = createRouter();

export default function App() {
  return <RouterProvider router={router} />;
}
