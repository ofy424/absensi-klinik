import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { useAuth } from '../context/AuthContext';

export function NotFoundPage() {
  const { user } = useAuth();
  return (
    <div className="not-found-page">
      <div className="not-found-card card">
        <span className="not-found-code">404</span>
        <h1>Halaman tidak ditemukan</h1>
        <p>Alamat yang Anda buka mungkin salah atau sudah dipindahkan.</p>
        <Link to={user ? '/' : '/masuk'} className="btn btn-primary btn-lg">
          <Icon name="home" size={19} /><span>{user ? 'Kembali ke beranda' : 'Ke halaman masuk'}</span>
        </Link>
      </div>
    </div>
  );
}
