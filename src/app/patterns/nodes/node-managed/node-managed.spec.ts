import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { client as nodesClient } from '../../../api/nodes/client.gen';
import { provideHeyApiClient } from '../../../api/nodes/client/client.gen';
import { nodesGoldenMaster } from '../../../../testing/golden-masters';
import { READ_FORBIDDEN } from '$core/nodes/nodes-refusals';
import { NodeManaged } from './node-managed';

const MANAGED = 'a node with managed platform objects, asked by an admin';
const API = '/nodes/api/nodes/laptop';
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('NodeManaged', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<NodeManaged>;

  afterEach(() => http.verify());

  const element = () => fixture.nativeElement as HTMLElement;
  const redraw = async () => {
    for (let turn = 0; turn < 3; turn++) {
      await settle();
      fixture.detectChanges();
    }
  };

  async function mount() {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(nodesClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(NodeManaged);
    fixture.componentRef.setInput('node', 'laptop');
    fixture.detectChanges();
    await redraw();
  }

  it('shows platform-only images, volumes, configs and secret names (never values)', async () => {
    await mount();
    http.expectOne(`${API}/images`).flush(nodesGoldenMaster(MANAGED, 'listNodeImages'));
    http.expectOne(`${API}/volumes`).flush(nodesGoldenMaster(MANAGED, 'listNodeVolumes'));
    http.expectOne(`${API}/configs`).flush(nodesGoldenMaster(MANAGED, 'listNodeConfigs'));
    http.expectOne(`${API}/secrets`).flush(nodesGoldenMaster(MANAGED, 'listNodeSecrets'));
    await redraw();

    const images = element().querySelector('[data-managed-images]')?.textContent ?? '';
    expect(images).toContain('registry.qits.example.org/qits/example');
    expect(images).toContain('8f434346648f');

    const volumes = element().querySelector('[data-managed-volumes]')?.textContent ?? '';
    expect(volumes).toContain('nodes-00000000-0000-4000-8000-000000000001-work');
    expect(volumes).toContain('container');
    expect(volumes).toContain('in use');

    const configs = element().querySelector('[data-managed-configs]')?.textContent ?? '';
    expect(configs).toContain('app-config');
    expect(configs).toContain('dev-qits-example');

    const secrets = [...element().querySelectorAll('[data-secret]')].map((el) =>
      el.textContent?.trim(),
    );
    expect(secrets).toEqual(['TOKEN', 'swarm-api-key']);
  });

  it('shows empty states when lists are empty', async () => {
    await mount();
    http.expectOne(`${API}/images`).flush({ images: [] });
    http.expectOne(`${API}/volumes`).flush({ volumes: [] });
    http.expectOne(`${API}/configs`).flush({ configs: [] });
    http.expectOne(`${API}/secrets`).flush({ secrets: [] });
    await redraw();

    expect(element().textContent).toContain('No platform images reported on this node.');
    expect(element().textContent).toContain('No platform volumes reported on this node.');
    expect(element().textContent).toContain('No platform configs reported on this node.');
    expect(element().textContent).toContain('No platform secrets reported on this node.');
  });

  it('shows 403 refusal and load failure with retry independently', async () => {
    await mount();
    http.expectOne(`${API}/images`).flush(null, { status: 403, statusText: 'Forbidden' });
    http
      .expectOne(`${API}/volumes`)
      .flush(null, { status: 503, statusText: 'Service Unavailable' });
    http.expectOne(`${API}/configs`).flush({ configs: [] });
    http.expectOne(`${API}/secrets`).flush({ secrets: [] });
    await redraw();

    expect(element().querySelector('[data-managed-images]')?.textContent).toContain(READ_FORBIDDEN);
    const volumes = element().querySelector('[data-managed-volumes]')!;
    expect(volumes.textContent).toContain('The volumes could not be read.');
    (volumes.querySelector('button') as HTMLButtonElement).click();
    await redraw();
    http.expectOne(`${API}/volumes`).flush(nodesGoldenMaster(MANAGED, 'listNodeVolumes'));
    await redraw();
    expect(volumes.textContent).toContain('nodes-00000000-0000-4000-8000-000000000001-work');
  });
});
