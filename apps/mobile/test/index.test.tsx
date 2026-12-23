import { brand } from '@kp/config';
import { resources } from '@kp/shared';
import { render, screen } from '@testing-library/react-native';
import IndexScreen from '../app/index';

it('renders the brand name from configuration', async () => {
  await render(<IndexScreen />);
  expect(screen.getByRole('header', { name: brand.name })).toBeTruthy();
  expect(Object.keys(resources)).toEqual(['uk', 'pl', 'en']);
});
