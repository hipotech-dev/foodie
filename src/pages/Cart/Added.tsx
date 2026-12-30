import { Link, Navigate, useParams } from 'react-router-dom';
import { useCart } from '../../store/cart';
import { LineCard } from '../../components/cart/LineCard';

export default function Added() {
  const { lineId } = useParams();
  const line = useCart((s) => s.lines.find((l) => l.id === lineId));
  if (!line) return <Navigate to="/bag" replace />;
  return (
    <div className="mx-auto max-w-lg space-y-4 pt-10">
      <h1 className="text-center text-2xl" role="status">Added to your bag</h1>
      <LineCard line={line} detailed />
      <Link to="/checkout" className="btn w-full">Proceed to checkout</Link>
      <Link to="/menu" className="btn-ghost w-full">Continue shopping</Link>
    </div>
  );
}
