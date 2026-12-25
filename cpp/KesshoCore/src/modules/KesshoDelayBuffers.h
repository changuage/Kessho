#pragma once
#include <algorithm>
#include <cmath>
#include <cstddef>
#include <vector>

namespace kessho::core::detail {
// Independent Delay A/B instances use the same fractional ring and lookahead
// implementation. Allocation is confined to prepare, never to the sample loop.
struct DelayLine {
  bool prepare(double sample_rate, float max_seconds) {
    const size_t samples = static_cast<size_t>(std::ceil(sample_rate * max_seconds)) + 4;
    buffer.assign(std::max<size_t>(samples, 8), 0.0f);
    write_index = 0;
    return !buffer.empty();
  }

  void reset() {
    std::fill(buffer.begin(), buffer.end(), 0.0f);
    write_index = 0;
  }

  float read(float delay_samples) const {
    if (buffer.empty()) return 0.0f;
    const float bounded = std::max(1.0f, std::min(static_cast<float>(buffer.size() - 3), delay_samples));
    float read_pos = static_cast<float>(write_index) - bounded;
    while (read_pos < 0.0f) {
      read_pos += static_cast<float>(buffer.size());
    }
    const int i0 = static_cast<int>(read_pos) % static_cast<int>(buffer.size());
    const int i1 = (i0 + 1) % static_cast<int>(buffer.size());
    const float frac = read_pos - std::floor(read_pos);
    return buffer[static_cast<size_t>(i0)] * (1.0f - frac) + buffer[static_cast<size_t>(i1)] * frac;
  }

  void write(float sample) {
    if (buffer.empty()) return;
    buffer[write_index] = sample;
    write_index = (write_index + 1) % buffer.size();
  }

  std::vector<float> buffer;
  size_t write_index = 0;
};

struct BlockDelay {
  void prepare(int frames) {
    buffer.assign(static_cast<size_t>(std::max(1, frames)), 0.0f);
    write_index = 0;
  }

  void reset() {
    std::fill(buffer.begin(), buffer.end(), 0.0f);
    write_index = 0;
  }

  float process(float input) {
    if (buffer.empty()) return input;
    const float output = buffer[write_index];
    buffer[write_index] = input;
    write_index = (write_index + 1) % buffer.size();
    return output;
  }

  std::vector<float> buffer;
  size_t write_index = 0;
};

} // namespace kessho::core::detail
