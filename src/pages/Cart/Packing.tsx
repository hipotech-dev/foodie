import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { useCart } from '../../store/cart';
import { useMenu } from '../../store/menu';
import { PackingScene } from '../../animations/PackingScene';
import { PlateView } from '../../components/food/PlateView';

export default function Packing() {
  const { lineId } = useParams();
  const line = useCart((s) => s.lines.find((l) => l.id === lineId));
  const product = useMenu((s) => s.menu)!.products.find((p) => p.id === line?.productId);
  const nav = useNavigate();
  if (!line || !product) return <Navigate to="/bag" replace />;
  return <PackingScene plate={<PlateView product={product} portionId={line.portionId} selections={line.selections} />} onDone={() => nav(`/added/${line.id}`, { replace: true })} />;
}
