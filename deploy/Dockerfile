FROM python:3.11-slim

# Hugging Face Spaces convention: run as this specific non-root user.
RUN useradd -m -u 1000 user
USER user
ENV HOME=/home/user \
    PATH=/home/user/.local/bin:$PATH \
    YOLO_CONFIG_DIR=/home/user/.config/Ultralytics

WORKDIR /app

COPY --chown=user requirements.txt .

# Install the CPU-only PyTorch build FIRST. Ultralytics depends on torch,
# but the default pip resolution grabs a CUDA-enabled build several GB
# larger than needed for a small CPU Space -- pre-installing the CPU
# build here means the next command sees torch as already satisfied.
RUN pip install --no-cache-dir --user torch --index-url https://download.pytorch.org/whl/cpu
RUN pip install --no-cache-dir --user -r requirements.txt

COPY --chown=user . .

# Hugging Face Docker Spaces expect the app on port 7860.
EXPOSE 7860

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "7860"]
