#version 330
in vec3 position, normal;
in vec2 uv;
in vec4 joints, weights;
uniform mat4 bones[124];
uniform mat4 camera;
out vec3 n, rest;
out vec2 tex;
void main() {
    ivec4 j = ivec4(joints);
    mat4 m = bones[j.x]*weights.x + bones[j.y]*weights.y + bones[j.z]*weights.z + bones[j.w]*weights.w;
    n = mat3(m) * normal;
    rest = position;
    tex = uv;
    gl_Position = camera * m * vec4(position, 1.0);
}
