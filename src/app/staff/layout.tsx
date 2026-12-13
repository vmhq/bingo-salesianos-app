import "../kumo.css";
import ProveedorKumo from "../kumo/ProveedorKumo";

export default function StaffLayout({ children }: { children: React.ReactNode }) {
  return <ProveedorKumo>{children}</ProveedorKumo>;
}
