"""A five-petal comb attached to the VRM head joint, in bind coordinates."""
import numpy as np


def comb(head):
    normal = np.array([-.74, .15, -.66])
    normal /= np.linalg.norm(normal)
    across = np.cross([0, 1, 0], normal)
    across /= np.linalg.norm(across)
    up = np.cross(normal, across)
    base = np.array([-.088, 1.512, -.072])
    u, v = np.mgrid[0:np.pi:13j, 0:2*np.pi:21j]
    sphere = np.column_stack([(np.sin(u)*np.cos(v)).ravel(), np.cos(u).ravel(), (np.sin(u)*np.sin(v)).ravel()])
    start = np.arange(u.size).reshape(u.shape)[:-1, :-1].ravel()
    faces = start[:, None] + np.array([0, 1, 21, 21, 1, 22])
    vertices, indices = [], []
    for angle in [-72, -36, 0, 36, 72, None]:
        a = np.radians(angle or 0)
        axis = up * np.cos(a) + across * np.sin(a)
        rotation = np.stack([np.cross(axis, normal), axis, normal])
        reach = .021 + .012 * np.cos(a)
        radii = [.0054, reach / 2, .0029] if angle is not None else [.005] * 3
        center = base + axis * reach / 2 if angle is not None else base + .003 * normal
        n = sphere / radii @ rotation
        n /= np.linalg.norm(n, axis=1)[:, None]
        data = np.zeros((len(sphere), 16), 'f4')
        data[:, :3], data[:, 3:6] = center + sphere * radii @ rotation, n
        data[:, 6:8] = sphere[:, :2] if angle is not None else [2, 2]
        data[:, 8], data[:, 12] = head, 1
        indices.append(faces + len(vertices) * len(sphere))
        vertices.append(data)
    return np.vstack(vertices), np.vstack(indices).astype('u4')
