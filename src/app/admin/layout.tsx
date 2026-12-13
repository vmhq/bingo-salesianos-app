import "../kumo.css";
import ProveedorKumo from "../kumo/ProveedorKumo";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <ProveedorKumo>{children}</ProveedorKumo>;
}
