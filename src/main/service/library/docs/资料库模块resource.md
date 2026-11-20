# 模块设计

提供虚拟文件系统，可以导入文件、创建文件夹等

epub文件导入时自动分片
pdf文件可选ocr功能，对于没有文字层的pdf，会提示需要ocr。ocr后面是分片(没有ocr也可以分片)

可重新分片，因为pdf可能在ocr前分片了，ocr后需要重新分片

epub、pdf分片后可启动embedding task，以支持RAG向量检索
